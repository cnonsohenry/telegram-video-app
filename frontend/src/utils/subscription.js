/**
 * frontend/src/utils/subscription.js
 * Centralized utility for creator subscription verification and video access gating.
 */

const runtimeUnlockedVideoIds = new Set();
const runtimeUnlockedGroupIds = new Set();
let cachedStoredUserRaw = null;
let cachedStoredUserObj = null;

function readStoredUserSnapshot() {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem("user");
    if (!raw) {
      cachedStoredUserRaw = null;
      cachedStoredUserObj = null;
      return null;
    }
    if (raw === cachedStoredUserRaw) return cachedStoredUserObj;
    cachedStoredUserRaw = raw;
    cachedStoredUserObj = JSON.parse(raw);
    return cachedStoredUserObj;
  } catch (_) {
    return null;
  }
}

export const syncStoredUnlocksFromUser = (user) => {
  runtimeUnlockedVideoIds.clear();
  runtimeUnlockedGroupIds.clear();
  if (!user) return;
  if (Array.isArray(user.unlocked_video_ids)) {
    for (const id of user.unlocked_video_ids) {
      if (id !== null && id !== undefined) runtimeUnlockedVideoIds.add(String(id));
    }
  }
  if (Array.isArray(user.unlocked_group_ids)) {
    for (const gid of user.unlocked_group_ids) {
      if (gid && gid !== "none") runtimeUnlockedGroupIds.add(String(gid));
    }
  }
};

export const markVideoUnlockedLocally = ({
  message_id,
  media_group_id,
  stars_balance,
  unlocked_video_ids,
  unlocked_group_ids
} = {}) => {
  if (Array.isArray(unlocked_video_ids)) {
    unlocked_video_ids.forEach((id) => id && runtimeUnlockedVideoIds.add(String(id)));
  }
  if (Array.isArray(unlocked_group_ids)) {
    unlocked_group_ids.forEach((gid) => gid && gid !== "none" && runtimeUnlockedGroupIds.add(String(gid)));
  }
  if (message_id) runtimeUnlockedVideoIds.add(String(message_id));
  if (media_group_id && media_group_id !== "none") {
    runtimeUnlockedGroupIds.add(String(media_group_id));
  }

  try {
    const raw = localStorage.getItem("user");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (typeof stars_balance === "number") parsed.stars_balance = stars_balance;
      const mergedVids = new Set([
        ...(Array.isArray(parsed.unlocked_video_ids) ? parsed.unlocked_video_ids.map(String) : []),
        ...runtimeUnlockedVideoIds
      ]);
      const mergedGroups = new Set([
        ...(Array.isArray(parsed.unlocked_group_ids) ? parsed.unlocked_group_ids.map(String) : []),
        ...runtimeUnlockedGroupIds
      ]);
      parsed.unlocked_video_ids = Array.from(mergedVids);
      parsed.unlocked_group_ids = Array.from(mergedGroups);
      const nextRaw = JSON.stringify(parsed);
      cachedStoredUserRaw = nextRaw;
      cachedStoredUserObj = parsed;
      localStorage.setItem("user", nextRaw);
    }
  } catch (_) {}

  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("videoUnlocked", {
        detail: { message_id, media_group_id, stars_balance }
      })
    );
  }
};

export const isVideoUnlockedByTokenOrRuntime = (user, video) => {
  if (!video) return false;
  if (video.is_unlocked) return true;
  const msgKey = video.message_id ? String(video.message_id) : (video.id ? String(video.id) : null);
  const groupKey = video.media_group_id && video.media_group_id !== "none" ? String(video.media_group_id) : null;

  if (msgKey && runtimeUnlockedVideoIds.has(msgKey)) return true;
  if (groupKey && runtimeUnlockedGroupIds.has(groupKey)) return true;

  const effectiveUser = user || readStoredUserSnapshot();
  if (!effectiveUser) return false;

  if (msgKey && Array.isArray(effectiveUser.unlocked_video_ids) && effectiveUser.unlocked_video_ids.some((id) => String(id) === msgKey)) {
    return true;
  }
  if (groupKey && Array.isArray(effectiveUser.unlocked_group_ids) && effectiveUser.unlocked_group_ids.some((g) => String(g) === groupKey)) {
    return true;
  }
  return false;
};

/**
 * Check if the user has access to play a video.
 * Public videos: Accessible to all.
 * Premium videos: Requires active subscription, individual Star unlock, ownership, or admin.
 */
export const isUserSubscribedToCreator = (user, video) => {
  if (!video) return false;

  const isPremium = String(video.category || "").toLowerCase().trim() === "premium" || video.is_premium === true;
  if (!isPremium) {
    return true;
  }

  // If already flagged as subscribed, unlocked, or granted access
  if (video.is_subscribed || video.has_access || isVideoUnlockedByTokenOrRuntime(user, video)) {
    return true;
  }

  const creatorHandle = getVideoCreatorHandle(video).toLowerCase();
  const isOfficialFreeBrand = creatorHandle === "naijahomemade";
  const isOfficialPaidVip = creatorHandle === "naijaxxx";

  if (isOfficialFreeBrand) {
    return true;
  }

  // If creator did not set any subscription fee (subscription_price <= 0), access is granted freely!
  if (!isOfficialPaidVip && video.subscription_price !== undefined && Number(video.subscription_price || 0) <= 0) {
    return true;
  }

  const effectiveUser = user || readStoredUserSnapshot();

  // If user is not logged in, they cannot have an active subscription to a paid video
  if (!effectiveUser) {
    return false;
  }

  // Admin access
  if (effectiveUser.role === "admin") {
    return true;
  }

  const uploaderId = video.uploader_id ? String(video.uploader_id) : null;

  // Owner check
  if (effectiveUser.username && effectiveUser.username.toLowerCase().replace(/^@/, "").trim() === creatorHandle) {
    return true;
  }
  if (uploaderId && (String(effectiveUser.id) === uploaderId || (effectiveUser.telegram_user_id && String(effectiveUser.telegram_user_id) === uploaderId))) {
    return true;
  }

  // Subscriptions array check
  if (Array.isArray(effectiveUser.subscriptions) && effectiveUser.subscriptions.length > 0) {
    const isSubscribed = effectiveUser.subscriptions.some(sub => {
      // Check creator username
      if (sub.creator_username) {
        const subHandle = sub.creator_username.toLowerCase().replace(/^@/, "").trim();
        if (subHandle === creatorHandle) return true;
      }
      // Check IDs
      if (uploaderId) {
        if (String(sub.creator_id) === uploaderId) return true;
        if (sub.telegram_user_id && String(sub.telegram_user_id) === uploaderId) return true;
      }
      // Legacy VIP creator @naijaxxx (ID 458)
      if (isOfficialPaidVip && String(sub.creator_id) === "458") {
        return true;
      }
      return false;
    });

    if (isSubscribed) return true;
  }

  // Platform All-Access VIP unlocks @naijaxxx AND all managed platform creators
  if (effectiveUser.is_premium && (isOfficialPaidVip || Boolean(video.is_managed) || Boolean(video.uploader_is_managed))) {
    return true;
  }

  return false;
};

/**
 * Returns the resolved creator username/handle for a video
 */
export const getVideoCreatorHandle = (video) => {
  if (!video) return "naijahomemade";
  let handle = video.uploader_handle || video.uploader_name || "naijahomemade";
  handle = String(handle).replace(/^@/, "").trim();
  if (!handle || handle.toLowerCase() === "member" || handle.toLowerCase() === "creator") {
    handle = "naijahomemade";
  }
  return handle;
};

/**
 * Check if the user is following a creator (general free follow)
 */
export const isUserFollowingCreator = (user, videoOrCreator) => {
  if (!user || !videoOrCreator) return false;
  const creatorHandle = (typeof videoOrCreator === "string" ? videoOrCreator : getVideoCreatorHandle(videoOrCreator)).toLowerCase().replace(/^@/, "").trim();
  const creatorId = videoOrCreator?.uploader_id ? String(videoOrCreator.uploader_id) : (videoOrCreator?.id ? String(videoOrCreator.id) : null);

  // Owner check
  if (user.username && user.username.toLowerCase().replace(/^@/, "").trim() === creatorHandle) {
    return true;
  }
  if (creatorId && (String(user.id) === creatorId || (user.telegram_user_id && String(user.telegram_user_id) === creatorId))) {
    return true;
  }

  // Follows array check
  if (Array.isArray(user.follows) && user.follows.length > 0) {
    return user.follows.some(f => {
      if (f.creator_username && f.creator_username.toLowerCase().replace(/^@/, "").trim() === creatorHandle) return true;
      if (creatorId && (String(f.creator_id) === creatorId || (f.telegram_user_id && String(f.telegram_user_id) === creatorId))) return true;
      return false;
    });
  }

  return false;
};

/**
 * Check if a user object is exempt from all ads
 * (Admin, VIP subscriber, Creator, Email-verified user, or active creator memberships)
 */
export const isUserAdExempt = (user) => {
  if (!user || typeof user !== "object") return false;
  if (user.role === "admin") return true;
  if (user.is_premium) return true;
  if (user.is_creator) return true;
  if (user.email_verified) return true;
  if (Array.isArray(user.subscriptions) && user.subscriptions.length > 0) return true;
  return false;
};

/**
 * Checks live user state as well as cached token/localStorage snapshots while /api/auth/me hydrates.
 */
export const isSessionAdExempt = (user) => {
  if (isUserAdExempt(user)) return true;
  if (typeof window === "undefined") return false;
  if (window.__isAdExemptUser === true) return true;
  try {
    if (!localStorage.getItem("token")) return false;
    if (localStorage.getItem("vip_ad_free") === "true") return true;
    const storedUser = readStoredUserSnapshot();
    if (isUserAdExempt(storedUser)) return true;
  } catch (_) {}
  return false;
};

