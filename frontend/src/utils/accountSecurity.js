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
export const checkUsernameAvailability = async (rawUsername, signal) => {
  const clean = normalizeUsernameInput(rawUsername);
  const res = await fetch(
    `${APP_CONFIG.apiUrl}/api/auth/check-username?username=${encodeURIComponent(clean)}`,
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
export const syncAfterUsernameChange = (updatedUser) => {
  clearCreatorCache();
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("refreshUser"));
    window.dispatchEvent(new CustomEvent("userAvatarUpdated", { detail: { user: updatedUser } }));
  }
};

/**
 * Persists a username change through PATCH /api/auth/username.
 */
export const updateAccountUsername = async (rawUsername) => {
  const validation = validateUsernameFormat(rawUsername);
  if (!validation.valid) {
    throw new Error(validation.error);
  }

  const res = await fetch(`${APP_CONFIG.apiUrl}/api/auth/username`, {
    method: "PATCH",
    headers: getAuthHeaders(true),
    body: JSON.stringify({ username: validation.clean })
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
export const updateAccountPassword = async ({ currentPassword = "", newPassword = "" }) => {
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
      new_password: newPassword
    })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || "Failed to update password.");
  }
  return data;
};
