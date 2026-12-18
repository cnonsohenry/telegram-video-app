/* =====================
   Backend: Authentication Logic
   File: backend/auth.js
===================== */
import 'dotenv/config'; 
import express from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { OAuth2Client } from "google-auth-library";
import { z } from "zod"; // 🟢 IMPORT ZOD
import { rateLimit } from "express-rate-limit";
import { sendReactEmail, sendHtmlEmail } from "./utils/mailer.js";
import WelcomeEmail from "./emails/WelcomeEmail.jsx";
import VerificationEmail from "./emails/VerificationEmail.jsx";
import { buildVerificationOtpEmail } from "./emails/emailTemplate.js";
import React from "react";
import pool from "./db.js";
import crmService from "./services/crmService.js";
import { purgeAvatarCache } from "./avatarCache.js";
import { recordServerBehaviorEvent, mergeViewerActivityToUser } from "./behaviorAnalytics.js";
import { extractClientInfo } from "./downloadTracker.js";

const router = express.Router();

// 🟢 1. SETUP
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || "12027172293-lrgugueucjjnvlg8ac09eqg820hner64.apps.googleusercontent.com";
const googleClient = new OAuth2Client(GOOGLE_CLIENT_ID);
export const JWT_SECRET = process.env.JWT_SECRET || "super_secret_key_change_me";

console.log(`[AUTH] System Start. Google Client ID: ${GOOGLE_CLIENT_ID ? "✅ Loaded" : "⚠️ MISSING"}`);

// 🛡️ SECURITY: Rate Limiters for Authentication & OTP Verification
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // max 10 failed/successful logins per 15 minutes per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many login attempts. Please wait 15 minutes before trying again." }
});

export const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5, // max 5 account registrations per hour per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many accounts registered from this IP. Please wait an hour." }
});

export const otpSendLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // max 5 OTP requests per 15 minutes per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many verification code requests. Please wait before requesting another." }
});

export const otpVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // max 10 verify attempts per 15 minutes per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many verification attempts. Please wait 15 minutes." }
});

export const accountUpdateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 15,
  skip: (req) => req.user?.role === "admin",
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many account update attempts. Please wait 15 minutes." }
});

// 🟢 2. SECURITY MIDDLEWARE (Anti-Identity-Swap)
router.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});

export const authenticateToken = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) return res.status(401).json({ error: "Unauthorized" });

  const token = authHeader.split(" ")[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = { id: decoded.id, role: decoded.role }; 
    next();
  } catch (err) {
    res.status(401).json({ error: "Session expired" });
  }
};

// 🟢 Middleware to strictly enforce email verification
export const requireEmailVerified = async (req, res, next) => {
  if (!req.user?.id) {
    return res.status(401).json({ error: "Unauthorized", requires_auth: true });
  }
  if (req.user.role === "admin") {
    return next();
  }
  try {
    const userRes = await pool.query(
      "SELECT id, email, username, COALESCE(email_verified, FALSE) as email_verified, is_managed, is_verified FROM app_users WHERE id = $1",
      [req.user.id]
    );
    const user = userRes.rows[0];
    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }
    const isVerified = Boolean(user.email_verified || user.is_managed || user.is_verified);
    if (!isVerified) {
      return res.status(403).json({
        error: "Email verification required to perform this action.",
        requires_email_verification: true,
        email: user.email
      });
    }
    req.user.email_verified = true;
    req.user.email = user.email;
    next();
  } catch (err) {
    console.error("[REQUIRE EMAIL VERIFIED ERROR]", err);
    res.status(500).json({ error: "Failed to verify email status" });
  }
};

/**
 * Resolves the effective target account for self-or-admin-managed operations.
 * - If no target_user_id is provided (or it equals req.user.id), operates on req.user.id.
 * - If a different target_user_id is provided, strictly verifies in PostgreSQL that:
 *   1. The authenticated caller has role === 'admin'
 *   2. The target user exists AND is a Managed Creator (is_managed = TRUE) or Userbot (is_userbot = TRUE)
 */
export async function resolveEffectiveTargetUser(req, dbClient = pool) {
  const rawTarget =
    req.body?.target_user_id ??
    req.query?.target_user_id ??
    req.headers?.["x-manage-user-id"];

  const actorId = Number(req.user?.id);
  if (!actorId || Number.isNaN(actorId)) {
    const err = new Error("Authentication required.");
    err.statusCode = 401;
    throw err;
  }

  if (rawTarget === undefined || rawTarget === null || String(rawTarget).trim() === "") {
    return { effectiveUserId: actorId, isAdminActing: false, actorUser: null, targetUser: null };
  }

  const targetId = Number(rawTarget);
  if (!Number.isInteger(targetId) || targetId <= 0) {
    const err = new Error("Invalid target user ID.");
    err.statusCode = 400;
    throw err;
  }

  if (targetId === actorId) {
    return { effectiveUserId: actorId, isAdminActing: false, actorUser: null, targetUser: null };
  }

  const [actorRes, targetRes] = await Promise.all([
    dbClient.query("SELECT id, username, role FROM app_users WHERE id = $1 LIMIT 1", [actorId]),
    dbClient.query(
      `SELECT id, username, role,
              COALESCE(is_managed, FALSE) AS is_managed,
              COALESCE(is_userbot, FALSE) AS is_userbot,
              COALESCE(is_creator, FALSE) AS is_creator
       FROM app_users WHERE id = $1 LIMIT 1`,
      [targetId]
    )
  ]);

  if (actorRes.rows.length === 0 || actorRes.rows[0].role !== "admin") {
    const err = new Error("Admin access required to manage another account.");
    err.statusCode = 403;
    throw err;
  }

  if (targetRes.rows.length === 0) {
    const err = new Error("Target account not found.");
    err.statusCode = 404;
    throw err;
  }

  const targetUser = targetRes.rows[0];
  if (!targetUser.is_managed && !targetUser.is_userbot) {
    const err = new Error("Profile settings access is restricted to managed creators and userbots.");
    err.statusCode = 403;
    throw err;
  }

  return {
    effectiveUserId: targetUser.id,
    isAdminActing: true,
    actorUser: actorRes.rows[0],
    targetUser
  };
}

/* =====================
   VALIDATION SCHEMAS
===================== */
const USERNAME_REGEX = /^[a-zA-Z0-9_-]+$/;
const RESERVED_USERNAMES = new Set([
  "admin", "administrator", "support", "help", "moderator", "mod",
  "system", "root", "staff", "official", "security", "billing",
  "null", "undefined", "anonymous", "guest", "user", "users",
  "explore", "home", "trends", "profile", "settings", "notifications",
  "messages", "dm", "dms", "search", "login", "register", "signup",
  "signin", "logout", "auth", "api", "assets", "static", "public",
  "privacy", "terms", "about", "creator", "creators", "vip", "premium",
  "knacks", "baddies", "hotties", "amateurs", "college", "community",
  "naijaxxx", "naijahomemade"
]);

const APP_USER_PUBLIC_SELECT = `id, email, username, avatar_url, role, settings, is_premium,
  is_creator, COALESCE(is_managed, FALSE) as is_managed,
  COALESCE(is_userbot, FALSE) as is_userbot, source_channel,
  COALESCE(is_banned, FALSE) as is_banned, ban_reason,
  display_name, creator_bio, banner_url, creator_category,
  subscription_price, social_links, is_verified, location, website,
  public_telegram_username, public_telegram_url, public_telegram_created_at,
  COALESCE(stars_balance, 0)::int as stars_balance,
  COALESCE(earned_stars, 0)::int as earned_stars,
  COALESCE(email_verified, FALSE) as email_verified,
  COALESCE(kyc_status, 'none') as kyc_status,
  kyc_rejection_reason, kyc_verified_at, telegram_user_id,
  (password_hash IS NOT NULL) as has_password`;

export const validateUsernameValue = (rawUsername, currentUsername = "", isAdmin = false) => {
  const clean = String(rawUsername || "").trim().replace(/^@+/, "");
  if (clean.length < 3) {
    return { valid: false, clean, reason: "short", error: "Username must be at least 3 characters." };
  }
  if (clean.length > 30) {
    return { valid: false, clean, reason: "long", error: "Username must be under 30 characters." };
  }
  if (!USERNAME_REGEX.test(clean)) {
    return {
      valid: false,
      clean,
      reason: "format",
      error: "Username can only contain letters, numbers, underscores, and hyphens."
    };
  }
  const lower = clean.toLowerCase();
  const currentLower = String(currentUsername || "").trim().replace(/^@+/, "").toLowerCase();
  if (!isAdmin && lower !== currentLower && RESERVED_USERNAMES.has(lower)) {
    return { valid: false, clean, reason: "reserved", error: "This username is reserved." };
  }
  return { valid: true, clean, reason: null, error: null };
};

const getUserVideoUnlocks = async (userId) => {
  if (!userId) return { videoIds: [], groupIds: [] };
  try {
    const unlocksRes = await pool.query(
      `SELECT message_id, media_group_id
       FROM premium_video_unlocks
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 3000`,
      [userId]
    );
    const videoIds = [];
    const groupSet = new Set();
    for (const row of unlocksRes.rows) {
      if (row.message_id) videoIds.push(String(row.message_id));
      if (row.media_group_id && row.media_group_id !== "none") {
        groupSet.add(String(row.media_group_id));
      }
    }
    return { videoIds, groupIds: Array.from(groupSet) };
  } catch (err) {
    return { videoIds: [], groupIds: [] };
  }
};

const attachUserSocialMetrics = async (user) => {
  const [userSubs, userFolls, followersCnt, videoUnlocks] = await Promise.all([
    getUserSubscriptions(user.id),
    getUserFollows(user.id),
    getUserFollowersCount(user.id, user.telegram_user_id),
    getUserVideoUnlocks(user.id)
  ]);
  user.subscriptions = userSubs;
  user.follows = userFolls;
  user.followers_count = followersCnt;
  user.following_count = userFolls.length;
  user.unlocked_video_ids = videoUnlocks.videoIds;
  user.unlocked_group_ids = videoUnlocks.groupIds;
  return user;
};

const googleSchema = z.object({
  token: z.string().min(1, { message: "Google token is required" }),
});

const registerSchema = z.object({
  email: z.string()
    .email({ message: "Invalid email format" })
    .max(255, { message: "Email is too long" }),
  password: z.string()
    .min(6, { message: "Password must be at least 6 characters" })
    .max(100, { message: "Password is too long" }),
  username: z.string()
    .min(3, { message: "Username must be at least 3 characters" })
    .max(30, { message: "Username must be under 30 characters" })
    .regex(USERNAME_REGEX, { message: "Username can only contain letters, numbers, underscores, and hyphens." })
    .optional(),
  is_creator: z.boolean().optional(),
  display_name: z.string().max(100).optional(),
  creator_category: z.string().max(50).optional(),
  creator_bio: z.string().max(500).optional(),
  subscription_price: z.number().min(0).optional(),
});

const loginSchema = z.object({
  email: z.string()
    .email({ message: "Invalid email format" }),
  password: z.string()
    .min(1, { message: "Password is required" }), 
});

const settingsSchema = z.object({
  target_user_id: z.union([z.number().int().positive(), z.string().regex(/^\d+$/)]).optional().nullable(),
  settings: z.object({
    theme: z.enum(["red", "orange", "dark", "light"]).optional(),
    private_profile: z.boolean().optional(),
    hide_follow_list: z.boolean().optional(),
    show_likes: z.boolean().optional(),
    allow_tips: z.boolean().optional(),
    autoplay_videos: z.boolean().optional(),
    data_saver: z.boolean().optional(),
    mute_start: z.boolean().optional(),
    notif_subs: z.boolean().optional(),
    notif_likes: z.boolean().optional(),
    notif_drops: z.boolean().optional(),
    preferred_categories: z.array(z.string().max(40)).max(12).optional(),
    onboarding_completed: z.boolean().optional(),
  })
});

// Helper to fetch active creator subscriptions
export const getUserSubscriptions = async (userId) => {
  if (!userId) return [];
  try {
    const subsResult = await pool.query(
      `SELECT cs.creator_id, cs.status, cs.expires_at,
              u.username as creator_username, u.display_name as creator_display_name,
              u.telegram_user_id
       FROM creator_subscriptions cs
       LEFT JOIN app_users u ON cs.creator_id = u.id OR (u.telegram_user_id IS NOT NULL AND cs.creator_id = u.telegram_user_id)
       WHERE cs.subscriber_id = $1 
         AND cs.status = 'active' 
         AND (cs.expires_at IS NULL OR cs.expires_at > NOW())`,
      [userId]
    );
    return subsResult.rows;
  } catch (err) {
    console.error("[GET USER SUBSCRIPTIONS ERROR]", err.message);
    return [];
  }
};

// Helper to fetch creator follows
export const getUserFollows = async (userId) => {
  if (!userId) return [];
  try {
    const followsResult = await pool.query(
      `SELECT cf.creator_id,
              u.username as creator_username, u.display_name as creator_display_name,
              u.avatar_url as creator_avatar, u.is_verified as creator_verified,
              u.telegram_user_id
       FROM creator_follows cf
       LEFT JOIN app_users u ON cf.creator_id = u.id OR (u.telegram_user_id IS NOT NULL AND cf.creator_id = u.telegram_user_id)
       WHERE cf.follower_id = $1`,
      [userId]
    );
    return followsResult.rows;
  } catch (err) {
    console.error("[GET USER FOLLOWS ERROR]", err.message);
    return [];
  }
};

// Helper to fetch followers count
export const getUserFollowersCount = async (userId, telegramUserId = null) => {
  if (!userId) return 0;
  try {
    const res = await pool.query(
      `SELECT COUNT(*) FROM creator_follows WHERE creator_id = $1 OR ($2::BIGINT IS NOT NULL AND creator_id = $2::BIGINT)`,
      [userId, telegramUserId || null]
    );
    return Number(res.rows[0]?.count || 0);
  } catch (err) {
    return 0;
  }
};

// Helper to process and upsert Google OAuth user
async function processGoogleIdToken(token, clientMeta = {}) {
  const ticket = await googleClient.verifyIdToken({
    idToken: token,
    audience: GOOGLE_CLIENT_ID,
  });
  
  const payload = ticket.getPayload();
  const { email, name, picture, sub: googleId } = payload;

  let baseUsername = (name || email.split('@')[0])
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 30);
  if (!baseUsername || baseUsername.length < 3) baseUsername = `user_${Date.now().toString().slice(-6)}`;

  let finalUsername = baseUsername;
  const existingUser = await pool.query("SELECT id, username FROM app_users WHERE email = $1", [email]);
  const isNewUser = existingUser.rows.length === 0;
  if (!isNewUser) {
    finalUsername = existingUser.rows[0].username;
  } else {
    const usernameCheck = await pool.query("SELECT id FROM app_users WHERE LOWER(username) = LOWER($1)", [finalUsername]);
    if (usernameCheck.rows.length > 0) {
      finalUsername = `${baseUsername.slice(0, 24)}_${Math.floor(1000 + Math.random() * 9000)}`;
    }
  }

  const userQuery = await pool.query(
    `INSERT INTO app_users (email, username, display_name, avatar_url, google_id, email_verified, signup_source, signup_country, signup_device, last_login_at, last_active_at) 
     VALUES ($1, $2, $3, $4, $5, TRUE, $6, $7, $8, NOW(), NOW()) 
     ON CONFLICT (email) DO UPDATE 
     SET avatar_url = CASE 
           WHEN app_users.avatar_url IS NOT NULL 
            AND app_users.avatar_url != '' 
            AND app_users.avatar_url NOT LIKE '%default-avatar%'
           THEN app_users.avatar_url
           ELSE COALESCE(EXCLUDED.avatar_url, app_users.avatar_url)
         END, 
         google_id = COALESCE(app_users.google_id, EXCLUDED.google_id),
         email_verified = TRUE,
         last_login_at = NOW(),
         last_active_at = NOW()
     RETURNING ${APP_USER_PUBLIC_SELECT}`,
    [
      email,
      finalUsername,
      name || finalUsername,
      picture,
      googleId,
      clientMeta.signupSource || "google",
      clientMeta.countryCode || null,
      clientMeta.deviceType || null
    ]
  );

  const user = await attachUserSocialMetrics(userQuery.rows[0]);
  const appToken = jwt.sign({ id: user.id, role: user.role }, JWT_SECRET, { expiresIn: "30d" });

  // 🟢 CRM Integration: Synchronize contact to Twenty CRM
  crmService.syncContact(user);

  return { token: appToken, user, isNewUser };
}

// 🟢 3. GOOGLE LOGIN (JSON / Popup / FedCM)
router.post("/google", async (req, res) => {
  const parsed = googleSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error?.issues?.[0]?.message || "Invalid input" });
  }

  try {
    const clientMeta = extractClientInfo(req);
    const { token, user, isNewUser } = await processGoogleIdToken(parsed.data.token, {
      ...clientMeta,
      signupSource: req.body?.signup_source || "google"
    });
    const viewerId = req.headers?.["x-viewer-id"] || req.body?.viewer_id || null;
    if (viewerId) {
      mergeViewerActivityToUser(pool, { userId: user.id, viewerId });
    }
    recordServerBehaviorEvent(pool, {
      req,
      userId: user.id,
      viewerId,
      eventType: isNewUser ? "signup_complete" : "login_success",
      targetType: "auth",
      category: "google"
    });
    res.json({ token, user });
  } catch (err) {
    console.error("[GOOGLE AUTH ERROR]", err.message);
    res.status(401).json({ error: "Google Authentication Failed" });
  }
});

function parseCookieHeader(header = "") {
  const out = {};
  if (!header || typeof header !== "string") return out;
  for (const part of header.split(";")) {
    const eqIdx = part.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key) out[key] = val;
  }
  return out;
}

function sanitizeReturnToPath(rawCookieVal) {
  if (!rawCookieVal || typeof rawCookieVal !== "string") return "/";
  let decoded = rawCookieVal;
  try {
    decoded = decodeURIComponent(rawCookieVal);
  } catch {
    return "/";
  }
  const trimmed = decoded.trim();
  if (!trimmed || trimmed.length > 420) return "/";
  if (/[\r\n\t\0]/.test(trimmed)) return "/";
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return "/";
  }
  try {
    const parsed = new URL(trimmed, "https://naijahomemade.com");
    if (parsed.origin !== "https://naijahomemade.com") return "/";
    const lowerPath = parsed.pathname.toLowerCase().replace(/\/+$/, "") || "/";
    if (lowerPath.startsWith("/api/") || lowerPath === "/api") return "/";
    if (lowerPath === "/login") return "/?tab=profile";
    parsed.searchParams.delete("auth_token");
    parsed.searchParams.delete("auth_error");
    const qs = parsed.searchParams.toString();
    return `${parsed.pathname}${qs ? `?${qs}` : ""}` || "/";
  } catch {
    return "/";
  }
}

function buildAuthRedirectUrl(returnToPath, paramName, paramValue) {
  const safeBase = sanitizeReturnToPath(returnToPath);
  const sep = safeBase.includes("?") ? "&" : "?";
  return `${safeBase}${sep}${paramName}=${encodeURIComponent(String(paramValue))}`;
}

function clearAuthReturnCookie(req, res) {
  const isHttps = req.secure || req.headers["x-forwarded-proto"] === "https";
  const attrs = isHttps
    ? "Path=/; Max-Age=0; SameSite=None; Secure"
    : "Path=/; Max-Age=0; SameSite=Lax";
  res.append("Set-Cookie", `nhm_return_to=; ${attrs}`);
}

// 🟢 3b. GOOGLE REDIRECT CALLBACK (ux_mode: "redirect")
router.post("/google/callback", async (req, res) => {
  const cookies = parseCookieHeader(req.headers.cookie || "");
  const returnTo = sanitizeReturnToPath(cookies.nhm_return_to);
  clearAuthReturnCookie(req, res);

  const credential = req.body?.credential || req.query?.credential;
  if (!credential) {
    return res.redirect(buildAuthRedirectUrl(returnTo, "auth_error", "missing_credential"));
  }

  try {
    const clientMeta = extractClientInfo(req);
    const { token, user, isNewUser } = await processGoogleIdToken(credential, {
      ...clientMeta,
      signupSource: "google_redirect"
    });
    recordServerBehaviorEvent(pool, {
      req,
      userId: user.id,
      eventType: isNewUser ? "signup_complete" : "login_success",
      targetType: "auth",
      category: "google_redirect"
    });
    return res.redirect(buildAuthRedirectUrl(returnTo, "auth_token", token));
  } catch (err) {
    console.error("[GOOGLE REDIRECT AUTH ERROR]", err.message);
    return res.redirect(buildAuthRedirectUrl(returnTo, "auth_error", "Google Authentication Failed"));
  }
});

// 🟢 4. REGISTER (Email/Password)
router.post("/register", registerLimiter, async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error?.issues?.[0]?.message || "Invalid input" });
  }

  const { email, password, username, display_name, creator_category, creator_bio } = parsed.data;

  try {
    const userCheck = await pool.query("SELECT id FROM app_users WHERE email = $1", [email]);
    if (userCheck.rows.length > 0) return res.status(400).json({ error: "Email already exists" });

    let desiredUsername = email.split('@')[0];
    if (username) {
      const check = validateUsernameValue(username);
      if (!check.valid) return res.status(400).json({ error: check.error });
      desiredUsername = check.clean;
    } else if (RESERVED_USERNAMES.has(desiredUsername.toLowerCase())) {
      desiredUsername = `${desiredUsername}_${Math.floor(100 + Math.random() * 900)}`;
    }
    const usernameCheck = await pool.query("SELECT id FROM app_users WHERE LOWER(username) = LOWER($1)", [desiredUsername]);
    if (usernameCheck.rows.length > 0) return res.status(400).json({ error: "Username already taken" });

    const salt = await bcrypt.genSalt(10);
    const hash = await bcrypt.hash(password, salt);

    // Note: Users start as normal social accounts; upgrading to monetized Creator requires Email + KYC verification
    const displayName = display_name?.trim() || desiredUsername;
    const category = creator_category?.trim() || "Member";
    const bio = creator_bio?.trim() || "";

    const clientMeta = extractClientInfo(req);
    const signupSource = String(req.body?.signup_source || "email").slice(0, 64);

    const newUser = await pool.query(
      `INSERT INTO app_users (
        email, password_hash, username, avatar_url, role,
        is_creator, display_name, creator_category, creator_bio, subscription_price, is_verified,
        email_verified, kyc_status, signup_source, signup_country, signup_device, last_login_at, last_active_at
      ) VALUES ($1, $2, $3, $4, 'user', FALSE, $5, $6, $7, 0, FALSE, FALSE, 'none', $8, $9, $10, NOW(), NOW()) 
      RETURNING ${APP_USER_PUBLIC_SELECT}`,
      [
        email, hash, desiredUsername, 
        "https://naijahomemade.com/assets/default-avatar.png",
        displayName, category, bio,
        signupSource, clientMeta.countryCode || null, clientMeta.deviceType || null
      ]
    );

    if (process.env.SEND_WELCOME_EMAIL === "true") {
      sendReactEmail(
        email,
        `Your Naijahomemade account is ready, ${desiredUsername}`,
        React.createElement(WelcomeEmail, { username: desiredUsername })
      ).catch(e => console.error("[WELCOME EMAIL ERROR]", e.message));
    }

    const token = jwt.sign({ id: newUser.rows[0].id, role: newUser.rows[0].role }, JWT_SECRET, { expiresIn: "30d" });
    const userData = newUser.rows[0];
    userData.subscriptions = [];
    userData.follows = [];
    userData.followers_count = 0;
    userData.following_count = 0;
    userData.unlocked_video_ids = [];
    userData.unlocked_group_ids = [];

    // 🟢 CRM Integration: Synchronize new user to Twenty CRM
    crmService.syncContact(userData);

    const viewerId = req.headers?.["x-viewer-id"] || req.body?.viewer_id || null;
    if (viewerId) {
      mergeViewerActivityToUser(pool, { userId: userData.id, viewerId });
    }
    recordServerBehaviorEvent(pool, {
      req,
      userId: userData.id,
      viewerId,
      eventType: "signup_complete",
      targetType: "auth",
      category: "email",
      metadata: { signup_source: signupSource }
    });

    res.json({ token, user: userData });
  } catch (err) {
    if (err?.code === "23505") {
      return res.status(400).json({ error: "Email or username already exists" });
    }
    console.error("[REGISTER ERROR]", err);
    res.status(500).json({ error: "Registration failed" });
  }
});

// 🟢 5. LOGIN (Email/Password)
router.post("/login", loginLimiter, async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error?.issues?.[0]?.message || "Invalid input" });
  }

  const { email, password } = parsed.data;

  try {
    const userResult = await pool.query("SELECT * FROM app_users WHERE email = $1", [email]);
    if (userResult.rows.length === 0) return res.status(400).json({ error: "User not found" });

    const user = userResult.rows[0];
    if (!user.password_hash) {
      return res.status(400).json({ error: "Account uses Google Login. Use Google Sign In." });
    }

    const validPass = await bcrypt.compare(password, user.password_hash);
    if (!validPass) {
      recordServerBehaviorEvent(pool, {
        req,
        userId: user.id,
        eventType: "login_failed",
        targetType: "auth",
        category: "email",
        metadata: { reason: "invalid_password" }
      });
      return res.status(400).json({ error: "Invalid password" });
    }

    await pool.query("UPDATE app_users SET last_login_at = NOW(), last_active_at = NOW() WHERE id = $1", [user.id]).catch(() => {});

    const viewerId = req.headers?.["x-viewer-id"] || req.body?.viewer_id || null;
    if (viewerId) {
      mergeViewerActivityToUser(pool, { userId: user.id, viewerId });
    }
    recordServerBehaviorEvent(pool, {
      req,
      userId: user.id,
      viewerId,
      eventType: "login_success",
      targetType: "auth",
      category: "email"
    });

    const token = jwt.sign({ id: user.id, role: user.role }, JWT_SECRET, { expiresIn: "30d" });
    const { password_hash, ...userData } = user;
    userData.has_password = Boolean(password_hash);
    userData.stars_balance = Number(userData.stars_balance || 0);
    userData.earned_stars = Number(userData.earned_stars || 0);
    await attachUserSocialMetrics(userData);
    res.json({ token, user: userData });
  } catch (err) {
    console.error("[LOGIN ERROR]", err);
    res.status(500).json({ error: "Login failed" });
  }
});

// 🟢 6. GET PROFILE
router.get("/me", authenticateToken, async (req, res) => {
  try {
    const userResult = await pool.query(
      `SELECT ${APP_USER_PUBLIC_SELECT}
       FROM app_users WHERE id = $1`,
      [req.user.id]
    );

    if (userResult.rows.length === 0) return res.status(404).json({ error: "User not found" });
    const user = await attachUserSocialMetrics(userResult.rows[0]);
    res.json(user);
  } catch (err) {
    res.status(401).json({ error: "Session expired" });
  }
});

// 🟢 6B. SEND EMAIL VERIFICATION OTP CODE (Rate-Limited & Secure)
router.post("/send-email-verification", authenticateToken, otpSendLimiter, async (req, res) => {
  const userId = req.user.id;
  const customEmail = req.body?.email ? String(req.body.email).trim().toLowerCase() : null;

  try {
    const userRes = await pool.query("SELECT id, email, username, display_name, email_verified FROM app_users WHERE id = $1", [userId]);
    if (userRes.rows.length === 0) return res.status(404).json({ error: "User not found" });

    const user = userRes.rows[0];
    let targetEmail = customEmail || user.email;

    if (!targetEmail || targetEmail.endsWith("@internal.naijahomemade.com")) {
      return res.status(400).json({ error: "Please provide a valid email address to verify." });
    }

    // 🛑 SECURITY FIX: Verify target email is not already taken by another account,
    // but DO NOT update app_users.email yet! Email is only updated AFTER successful OTP verification.
    if (customEmail && customEmail !== user.email) {
      const checkDup = await pool.query("SELECT id FROM app_users WHERE LOWER(email) = LOWER($1) AND id != $2", [customEmail, userId]);
      if (checkDup.rows.length > 0) {
        return res.status(400).json({ error: "This email address is already linked to another account." });
      }
    } else if (user.email_verified) {
      return res.json({ success: true, already_verified: true, message: "Your email is already verified!" });
    }

    // Rate limit: check if a code was sent in the last 45 seconds
    const recentRes = await pool.query(
      `SELECT created_at FROM email_verification_codes 
       WHERE user_id = $1 AND created_at > NOW() - INTERVAL '45 seconds' 
       ORDER BY created_at DESC LIMIT 1`,
      [userId]
    );
    if (recentRes.rows.length > 0) {
      return res.status(429).json({ error: "Please wait 45 seconds before requesting another verification code." });
    }

    const code = String(Math.floor(100000 + Math.random() * 900000)); // 6-digit OTP

    const insertRes = await pool.query(
      `INSERT INTO email_verification_codes (user_id, email, code, expires_at, attempts)
       VALUES ($1, $2, $3, NOW() + INTERVAL '15 minutes', 0)
       RETURNING id`,
      [userId, targetEmail, code]
    );
    const codeId = insertRes.rows[0]?.id;

    const recipientName = user.display_name || user.username || "Member";
    const subject = `Your Naijahomemade verification code: ${code}`;
    const emailElement = React.createElement(VerificationEmail, {
      recipientName,
      code,
      expiresMinutes: 15
    });

    const mailRes = await sendReactEmail(targetEmail, subject, emailElement);
    if (!mailRes.success) {
      console.error("[EMAIL OTP] Delivery failed across all providers:", mailRes.error);
      if (codeId) {
        await pool.query("DELETE FROM email_verification_codes WHERE id = $1", [codeId]).catch(() => {});
      }
      return res.status(503).json({
        error: "Could not deliver the verification email right now. Please try again shortly."
      });
    }

    res.json({
      success: true,
      email: targetEmail,
      message: `A 6-digit verification code has been sent to ${targetEmail}.`
    });
  } catch (err) {
    console.error("[SEND EMAIL OTP ERROR]", err);
    res.status(500).json({ error: "Failed to send verification code" });
  }
});

// 🟢 6C. VERIFY EMAIL OTP CODE (Lockout & Brute-Force Protected)
router.post("/verify-email-code", authenticateToken, otpVerifyLimiter, async (req, res) => {
  const userId = req.user.id;
  const code = String(req.body?.code || "").trim();

  if (!code || code.length < 6) {
    return res.status(400).json({ error: "Please enter a valid 6-digit verification code." });
  }

  try {
    const codeRes = await pool.query(
      `SELECT id, email, code, COALESCE(attempts, 0) as attempts, expires_at 
       FROM email_verification_codes
       WHERE user_id = $1 AND used = FALSE AND expires_at > NOW()
       ORDER BY created_at DESC LIMIT 1`,
      [userId]
    );

    if (codeRes.rows.length === 0) {
      return res.status(400).json({ error: "No active verification code found or code has expired. Please request a new one." });
    }

    const record = codeRes.rows[0];

    // 🛑 LOCKOUT: Invalidate code after 5 failed attempts
    if (record.attempts >= 5) {
      await pool.query("UPDATE email_verification_codes SET used = TRUE WHERE id = $1", [record.id]);
      return res.status(429).json({ error: "Too many failed attempts. This code has been invalidated for security. Please request a new code." });
    }

    // Compare code
    if (record.code !== code) {
      await pool.query("UPDATE email_verification_codes SET attempts = COALESCE(attempts, 0) + 1 WHERE id = $1", [record.id]);
      const remainingAttempts = 5 - (record.attempts + 1);
      return res.status(400).json({ 
        error: `Invalid verification code. ${remainingAttempts > 0 ? `${remainingAttempts} attempt${remainingAttempts === 1 ? '' : 's'} remaining.` : 'Code has been invalidated.'}` 
      });
    }

    // Code matched! Mark code as used and update user's email & email_verified
    await pool.query("UPDATE email_verification_codes SET used = TRUE WHERE id = $1", [record.id]);

    const updatedUserRes = await pool.query(
      `UPDATE app_users 
       SET email_verified = TRUE, email = $1
       WHERE id = $2
       RETURNING ${APP_USER_PUBLIC_SELECT}`,
      [record.email, userId]
    );

    const verifiedUser = updatedUserRes.rows[0];

    // 🟢 CRM Integration: Synchronize verified contact to Twenty CRM
    crmService.syncContact(verifiedUser);

    recordServerBehaviorEvent(pool, {
      req,
      userId,
      eventType: "email_verified",
      targetType: "auth",
      category: "otp"
    });

    res.json({
      success: true,
      email_verified: true,
      user: verifiedUser,
      message: "Email verified successfully!"
    });
  } catch (err) {
    console.error("[VERIFY EMAIL OTP ERROR]", err);
    res.status(500).json({ error: "Failed to verify email code" });
  }
});

// 🟢 7. UPDATE SETTINGS (Theme & Privacy Sync — supports Admin managing Managed Creators & Userbots)
router.patch("/settings", authenticateToken, async (req, res) => {
  const parsed = settingsSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error?.issues?.[0]?.message || "Invalid settings payload" });
  }

  const { settings } = parsed.data;

  try {
    const { effectiveUserId, isAdminActing } = await resolveEffectiveTargetUser(req);
    const query = `
      UPDATE app_users 
      SET settings = COALESCE(settings, '{}'::jsonb) || $1 
      WHERE id = $2 
      RETURNING settings;
    `;

    const result = await pool.query(query, [JSON.stringify(settings), effectiveUserId]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "User not found" });
    }
    recordServerBehaviorEvent(pool, {
      req,
      userId: effectiveUserId,
      eventType: "setting_change",
      targetType: "settings",
      targetId: Object.keys(settings || {}).join(",") || "preferences",
      metadata: { keys: Object.keys(settings || {}), ...(isAdminActing ? { managed_by_admin_id: req.user.id } : {}) }
    });
    res.json({ success: true, settings: result.rows[0].settings });
  } catch (err) {
    console.error("[SETTINGS ERROR]", err);
    res.status(err.statusCode || 500).json({ error: err.message || "Failed to sync settings" });
  }
});

const passwordUpdateSchema = z.object({
  target_user_id: z.union([z.number().int().positive(), z.string().regex(/^\d+$/)]).optional().nullable(),
  current_password: z.string().max(128).optional().nullable(),
  new_password: z.string()
    .min(6, { message: "New password must be at least 6 characters." })
    .max(100, { message: "New password must be under 100 characters." })
});

// 🟢 8. CHECK USERNAME AVAILABILITY
router.get("/check-username", async (req, res) => {
  const { username, exclude_id, target_user_id } = req.query;
  let excludeId = null;
  let isAdmin = false;

  const authHeader = req.headers["authorization"];
  const token = authHeader && authHeader.split(" ")[1];
  if (token) {
    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      if (decoded?.id) excludeId = Number(decoded.id);
      if (decoded?.role === "admin") {
        isAdmin = true;
        const requestedExclude = Number(exclude_id || target_user_id);
        if (Number.isInteger(requestedExclude) && requestedExclude > 0) {
          excludeId = requestedExclude;
        }
      }
    } catch {
      // Ignore expired/invalid optional token on public username lookup
    }
  }

  const check = validateUsernameValue(username, "", isAdmin);
  if (!check.valid) {
    if (check.reason === "reserved" && excludeId) {
      // Allow canonical/existing holder checking their own reserved username
      try {
        const selfRes = await pool.query(
          "SELECT id FROM app_users WHERE LOWER(username) = LOWER($1) LIMIT 1",
          [check.clean]
        );
        if (selfRes.rows.length > 0 && Number(selfRes.rows[0].id) === excludeId) {
          return res.json({ available: true, own: true });
        }
      } catch {}
    }
    return res.json({ available: false, reason: check.reason, error: check.error });
  }

  try {
    const result = await pool.query(
      "SELECT id FROM app_users WHERE LOWER(username) = LOWER($1) AND ($2::INT IS NULL OR id != $2) LIMIT 1",
      [check.clean, excludeId]
    );
    res.json({ available: result.rows.length === 0 });
  } catch (err) {
    console.error("[USERNAME CHECK ERROR]", err);
    res.status(500).json({ error: "Failed to check username" });
  }
});

// 🟢 9. CHANGE USERNAME (Authenticated, Transactional & Cache-Synced — supports Admin managing Managed Creators & Userbots)
router.patch("/username", authenticateToken, accountUpdateLimiter, async (req, res) => {
  const rawUsername = req.body?.username;
  const client = await pool.connect();

  try {
    const { effectiveUserId: userId, isAdminActing } = await resolveEffectiveTargetUser(req, client);
    await client.query("BEGIN");

    const currentRes = await client.query(
      `SELECT id, username, role, telegram_user_id, source_channel
       FROM app_users
       WHERE id = $1
       FOR UPDATE`,
      [userId]
    );

    if (currentRes.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "User not found" });
    }

    const currentUser = currentRes.rows[0];
    const validation = validateUsernameValue(
      rawUsername,
      currentUser.username,
      isAdminActing || currentUser.role === "admin"
    );

    if (!validation.valid) {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: validation.error, reason: validation.reason });
    }

    if (validation.clean === currentUser.username) {
      const sameRes = await client.query(
        `SELECT ${APP_USER_PUBLIC_SELECT} FROM app_users WHERE id = $1`,
        [userId]
      );
      await client.query("COMMIT");
      const sameUser = await attachUserSocialMetrics(sameRes.rows[0]);
      return res.json({
        success: true,
        unchanged: true,
        user: sameUser,
        message: "Username is unchanged."
      });
    }

    const dupRes = await client.query(
      `SELECT id FROM app_users WHERE LOWER(username) = LOWER($1) AND id != $2 LIMIT 1`,
      [validation.clean, userId]
    );
    if (dupRes.rows.length > 0) {
      await client.query("ROLLBACK");
      return res.status(409).json({ error: "Username is already taken. Please choose another." });
    }

    const updatedRes = await client.query(
      `UPDATE app_users
       SET username = $1
       WHERE id = $2
       RETURNING ${APP_USER_PUBLIC_SELECT}`,
      [validation.clean, userId]
    );

    await client.query(
      `UPDATE creator_stories
       SET username = $1
       WHERE creator_id = $2
          OR (creator_id IS NULL AND $3::TEXT IS NOT NULL AND LOWER(username) = LOWER($3))`,
      [validation.clean, userId, currentUser.username]
    );

    await client.query(
      `UPDATE creator_story_highlights
       SET username = $1
       WHERE creator_id = $2
          OR (creator_id IS NULL AND $3::TEXT IS NOT NULL AND LOWER(username) = LOWER($3))`,
      [validation.clean, userId, currentUser.username]
    );

    await client.query("SAVEPOINT sync_legacy_users");
    try {
      await client.query(
        `UPDATE users
         SET username = $1
         WHERE user_id = $2
            OR ($3::BIGINT IS NOT NULL AND user_id = $3::BIGINT)`,
        [validation.clean, userId, currentUser.telegram_user_id || null]
      );
      await client.query("RELEASE SAVEPOINT sync_legacy_users");
    } catch (legacyErr) {
      await client.query("ROLLBACK TO SAVEPOINT sync_legacy_users");
      console.warn("[USERNAME UPDATE] Legacy users sync skipped:", legacyErr.message);
    }

    await client.query("COMMIT");

    purgeAvatarCache([
      userId,
      currentUser.username,
      validation.clean,
      currentUser.telegram_user_id,
      currentUser.source_channel
    ]);

    const updatedUser = await attachUserSocialMetrics(updatedRes.rows[0]);
    crmService.syncContact(updatedUser);

    recordServerBehaviorEvent(pool, {
      req,
      userId,
      eventType: "setting_change",
      targetType: "username",
      targetId: validation.clean
    });

    return res.json({
      success: true,
      user: updatedUser,
      message: "Username updated successfully!"
    });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    if (err?.code === "23505") {
      return res.status(409).json({ error: "Username is already taken. Please choose another." });
    }
    console.error("[USERNAME UPDATE ERROR]", err);
    return res.status(err.statusCode || 500).json({ error: err.message || "Failed to update username" });
  } finally {
    client.release();
  }
});

// 🟢 10. CHANGE OR SET PASSWORD (Authenticated — supports Admin managing Managed Creators & Userbots)
router.patch("/password", authenticateToken, accountUpdateLimiter, async (req, res) => {
  const parsed = passwordUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error?.issues?.[0]?.message || "Invalid password payload" });
  }

  const { current_password, new_password } = parsed.data;

  try {
    const { effectiveUserId: userId, isAdminActing } = await resolveEffectiveTargetUser(req);
    const userRes = await pool.query(
      "SELECT id, password_hash FROM app_users WHERE id = $1",
      [userId]
    );
    if (userRes.rows.length === 0) {
      return res.status(404).json({ error: "User not found" });
    }

    const existingUser = userRes.rows[0];
    const hadPassword = Boolean(existingUser.password_hash);

    if (hadPassword && !isAdminActing) {
      if (!current_password) {
        return res.status(400).json({ error: "Current password is required." });
      }
      const isMatch = await bcrypt.compare(current_password, existingUser.password_hash);
      if (!isMatch) {
        return res.status(400).json({ error: "Current password is incorrect." });
      }
      if (current_password === new_password) {
        return res.status(400).json({ error: "New password must be different from your current password." });
      }
    }

    const salt = await bcrypt.genSalt(10);
    const newHash = await bcrypt.hash(new_password, salt);

    await pool.query(
      "UPDATE app_users SET password_hash = $1 WHERE id = $2",
      [newHash, userId]
    );

    return res.json({
      success: true,
      has_password: true,
      message: isAdminActing
        ? "Account password updated successfully!"
        : hadPassword
          ? "Password updated successfully!"
          : "Password set successfully! You can now also sign in with email and password."
    });
  } catch (err) {
    console.error("[PASSWORD UPDATE ERROR]", err);
    return res.status(err.statusCode || 500).json({ error: err.message || "Failed to update password" });
  }
});

export default router;