import { APP_CONFIG } from "../config";
import { clearCreatorCache } from "./creatorProfileCache";

export const USERNAME_REGEX = /^[a-zA-Z0-9_-]+$/;

/**
 * Normalizes a username input string by removing leading '@' and outer spaces.
 */
export const normalizeUsernameInput = (raw) =>
  String(raw || "").trim().replace(/^@+/, "");

/**
 * Validates username length and allowed characters on the client before API checks.
 */
export const validateUsernameFormat = (raw) => {
  const clean = normalizeUsernameInput(raw);
  if (clean.length < 3) {
    return { valid: false, clean, error: "Username must be at least 3 characters." };
  }
  if (clean.length > 30) {
    return { valid: false, clean, error: "Username must be under 30 characters." };
  }
  if (!USERNAME_REGEX.test(clean)) {
    return {
      valid: false,
      clean,
      error: "Username can only contain letters, numbers, underscores, and hyphens."
    };
  }
  return { valid: true, clean, error: null };
};

const getAuthHeaders = (includeContentType = false) => {
  const token = localStorage.getItem("token");
  const headers = {};
  if (includeContentType) headers["Content-Type"] = "application/json";
  if (token) headers["Authorization"] = `Bearer ${token}`;
  return headers;
};

/**
 * Queries backend username availability, sending Bearer auth when available
 * so current-user capitalization changes or existing handles resolve accurately.
 */
export const checkUsernameAvailability = async (rawUsername, signal, excludeUserId = null) => {
  const clean = normalizeUsernameInput(rawUsername);
  const excludeQuery = excludeUserId ? `&exclude_id=${encodeURIComponent(excludeUserId)}` : "";
  const res = await fetch(
    `${APP_CONFIG.apiUrl}/api/auth/check-username?username=${encodeURIComponent(clean)}${excludeQuery}`,
    {
      headers: getAuthHeaders(false),
      signal
    }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || "Unable to verify username availability.");
  }
  return data;
};

/**
 * Clears creator profile caches and notifies mounted app views after account identity changes.
 */
export const syncAfterUsernameChange = (updatedUser, { skipSelfRefresh = false, oldUsername = null } = {}) => {
  clearCreatorCache();
  if (typeof window !== "undefined") {
    if (!skipSelfRefresh) {
      window.dispatchEvent(new CustomEvent("refreshUser"));
    }
    if (oldUsername && updatedUser?.username && oldUsername.toLowerCase() !== updatedUser.username.toLowerCase()) {
      window.dispatchEvent(
        new CustomEvent("creatorUsernameUpdated", {
          detail: { oldUsername, newUsername: updatedUser.username, user: updatedUser }
        })
      );
    }
    window.dispatchEvent(
      new CustomEvent("userAvatarUpdated", {
        detail: {
          user: updatedUser,
          userId: updatedUser?.id,
          username: updatedUser?.username,
          avatarUrl: updatedUser?.avatar_url
        }
      })
    );
  }
};

/**
 * Persists a username change through PATCH /api/auth/username.
 */
export const updateAccountUsername = async (rawUsername, { targetUserId = null } = {}) => {
  const validation = validateUsernameFormat(rawUsername);
  if (!validation.valid) {
    throw new Error(validation.error);
  }

  const res = await fetch(`${APP_CONFIG.apiUrl}/api/auth/username`, {
    method: "PATCH",
    headers: getAuthHeaders(true),
    body: JSON.stringify({
      username: validation.clean,
      ...(targetUserId ? { target_user_id: targetUserId } : {})
    })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || "Failed to update username.");
  }
  return data;
};

/**
 * Persists a password update (or first-time password creation for Google accounts)
 * through PATCH /api/auth/password.
 */
export const updateAccountPassword = async ({ currentPassword = "", newPassword = "", targetUserId = null }) => {
  if (!newPassword || newPassword.length < 6) {
    throw new Error("New password must be at least 6 characters.");
  }
  if (newPassword.length > 100) {
    throw new Error("New password must be under 100 characters.");
  }

  const res = await fetch(`${APP_CONFIG.apiUrl}/api/auth/password`, {
    method: "PATCH",
    headers: getAuthHeaders(true),
    body: JSON.stringify({
      current_password: currentPassword || undefined,
      new_password: newPassword,
      ...(targetUserId ? { target_user_id: targetUserId } : {})
    })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || "Failed to update password.");
  }
  return data;
};
