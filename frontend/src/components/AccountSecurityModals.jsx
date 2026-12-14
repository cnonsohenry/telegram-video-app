import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, CheckCircle2, Eye, EyeOff, Loader2, Lock, User, X } from "lucide-react";
import useUsernameAvailability from "../hooks/useUsernameAvailability";
import { showToast } from "../utils/toast";
import {
  normalizeUsernameInput,
  syncAfterUsernameChange,
  updateAccountPassword,
  updateAccountUsername
} from "../utils/accountSecurity";

/**
 * Shared availability indicator for username inputs across Settings and Edit Profile.
 */
export const UsernameAvailabilityNotice = ({ status, error }) => {
  if (status === "unchanged" || status === "idle") {
    return (
      <div style={{ fontSize: "12.5px", color: "#a1a1aa", marginTop: "6px" }}>
        3–30 characters. Letters, numbers, underscores, and hyphens.
      </div>
    );
  }
  if (status === "checking") {
    return (
      <div style={{ ...feedbackRowStyle, color: "#a1a1aa" }}>
        <Loader2 size={14} style={{ animation: "nhmAccountSpin 0.9s linear infinite" }} />
        <span>Checking availability...</span>
        <style>{`@keyframes nhmAccountSpin { to { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }
  if (status === "available") {
    return (
      <div style={{ ...feedbackRowStyle, color: "#34d399" }}>
        <CheckCircle2 size={14} strokeWidth={2.4} />
        <span>Username is available</span>
      </div>
    );
  }
  return (
    <div style={{ ...feedbackRowStyle, color: "#f43f5e" }}>
      <AlertCircle size={14} strokeWidth={2.4} />
      <span>{error || "Username is unavailable"}</span>
    </div>
  );
};

export default function AccountSecurityModals({
  mode,
  user,
  isDesktop,
  onClose,
  onUpdateUser,
  targetUserId = null,
  adminManageMode = false,
  zIndex = null
}) {
  const [usernameInput, setUsernameInput] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    if (mode === "username") {
      setUsernameInput(user?.username || "");
      setErrorMsg("");
      setSubmitting(false);
    } else if (mode === "password") {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setShowCurrent(false);
      setShowNew(false);
      setShowConfirm(false);
      setErrorMsg("");
      setSubmitting(false);
    }
  }, [mode, user?.username]);

  const usernameCheck = useUsernameAvailability(
    usernameInput,
    user?.username || "",
    mode === "username",
    targetUserId
  );

  if (!mode) return null;

  const isAdminTargetMode = Boolean(adminManageMode || targetUserId);
  const hasPassword = user?.has_password !== false;
  const requiresCurrentPassword = hasPassword && !isAdminTargetMode;
  const normalizedUsername = normalizeUsernameInput(usernameInput);
  const originalUsername = normalizeUsernameInput(user?.username || "");
  const isUsernameChanged = normalizedUsername !== originalUsername;
  const canSaveUsername =
    !submitting &&
    isUsernameChanged &&
    (usernameCheck.status === "available" || usernameCheck.status === "unchanged");

  const passwordsMatch = !confirmPassword || newPassword === confirmPassword;

  const handleSubmitUsername = async (e) => {
    e.preventDefault();
    if (!canSaveUsername) return;

    setSubmitting(true);
    setErrorMsg("");
    try {
      const prevUsername = user?.username || "";
      const data = await updateAccountUsername(normalizedUsername, { targetUserId });
      if (data?.user) {
        syncAfterUsernameChange(data.user, {
          skipSelfRefresh: isAdminTargetMode,
          oldUsername: isAdminTargetMode ? prevUsername : null
        });
        onUpdateUser?.(data.user);
      }
      showToast(data?.message || "Username updated!", "success");
      onClose?.();
    } catch (err) {
      setErrorMsg(err.message || "Failed to update username.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitPassword = async (e) => {
    e.preventDefault();
    setErrorMsg("");

    if (requiresCurrentPassword && !currentPassword) {
      setErrorMsg("Please enter your current password.");
      return;
    }
    if (!newPassword || newPassword.length < 6) {
      setErrorMsg("New password must be at least 6 characters.");
      return;
    }
    if (newPassword.length > 100) {
      setErrorMsg("New password must be under 100 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg("New passwords do not match.");
      return;
    }
    if (requiresCurrentPassword && currentPassword === newPassword) {
      setErrorMsg("New password must be different from your current password.");
      return;
    }

    setSubmitting(true);
    try {
      const data = await updateAccountPassword({
        currentPassword: requiresCurrentPassword ? currentPassword : "",
        newPassword,
        targetUserId
      });
      onUpdateUser?.({ ...(user || {}), has_password: true });
      if (!isAdminTargetMode && typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("refreshUser"));
      }
      showToast(data?.message || "Password updated!", "success");
      onClose?.();
    } catch (err) {
      setErrorMsg(err.message || "Failed to update password.");
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      style={{
        ...backdropStyle,
        ...(zIndex ? { zIndex } : {}),
        alignItems: isDesktop ? "center" : "flex-start",
        padding: isDesktop
          ? "24px 16px"
          : "max(18px, env(safe-area-inset-top)) 14px 28px"
      }}
      onClick={() => !submitting && onClose?.()}
    >
      <div
        style={cardStyle}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={
          mode === "username"
            ? "Change username"
            : hasPassword
              ? "Change password"
              : "Set password"
        }
      >
        <div style={headerStyle}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <div style={headerIconBadgeStyle}>
              {mode === "username" ? (
                <User size={18} strokeWidth={1.75} color="#f3f4f6" />
              ) : (
                <Lock size={18} strokeWidth={1.75} color="#f3f4f6" />
              )}
            </div>
            <div>
              <h3 style={titleStyle}>
                {mode === "username"
                  ? "Change username"
                  : hasPassword
                    ? "Change password"
                    : "Set account password"}
              </h3>
              <div style={{ fontSize: "12.5px", color: "#a1a1aa", marginTop: "2px" }}>
                {mode === "username"
                  ? isAdminTargetMode
                    ? `Rename @${user?.username || "account"}'s handle and profile URL`
                    : "Choose how others mention and find your profile"
                  : isAdminTargetMode
                    ? `Set or reset login password for @${user?.username || "account"}`
                    : hasPassword
                      ? "Use a strong password of at least 6 characters"
                      : "Add a password so you can sign in with email too"}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => !submitting && onClose?.()}
            style={closeBtnStyle}
            aria-label="Close"
          >
            <X size={20} strokeWidth={2.3} color="#a1a1aa" />
          </button>
        </div>

        {errorMsg && (
          <div style={errorBannerStyle}>
            <AlertCircle size={16} strokeWidth={2.3} style={{ flexShrink: 0 }} />
            <span>{errorMsg}</span>
          </div>
        )}

        {mode === "username" ? (
          <form onSubmit={handleSubmitUsername} style={formStyle}>
            <label style={labelStyle}>
              <span>New username</span>
              <div style={inputShellStyle}>
                <span style={{ color: "#71717a", fontWeight: "700", fontSize: "15.5px" }}>@</span>
                <input
                  type="text"
                  value={usernameInput}
                  onChange={(e) => setUsernameInput(e.target.value.replace(/\s+/g, ""))}
                  maxLength={30}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  autoFocus
                  placeholder="username"
                  style={inputStyle}
                />
              </div>
              <UsernameAvailabilityNotice
                status={usernameCheck.status}
                error={usernameCheck.error}
              />
            </label>

            <p style={hintParagraphStyle}>
              Your profile URL, stories, and creator tag update immediately after saving.
            </p>

            <div style={footerActionsStyle}>
              <button
                type="button"
                onClick={() => !submitting && onClose?.()}
                disabled={submitting}
                style={secondaryBtnStyle}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!canSaveUsername}
                style={{
                  ...primaryBtnStyle,
                  opacity: canSaveUsername ? 1 : 0.45,
                  cursor: canSaveUsername ? "pointer" : "not-allowed"
                }}
              >
                {submitting ? "Saving..." : "Save username"}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleSubmitPassword} style={formStyle}>
            {isAdminTargetMode ? (
              <div style={infoBannerStyle}>
                Admin reset: enter a new password for @{user?.username || "account"} directly (no current password required).
              </div>
            ) : !hasPassword && (
              <div style={infoBannerStyle}>
                You currently sign in with Google. Setting a password also lets you sign in with your email.
              </div>
            )}

            {requiresCurrentPassword && (
              <PasswordInputField
                label="Current password"
                value={currentPassword}
                onChange={setCurrentPassword}
                visible={showCurrent}
                onToggleVisible={() => setShowCurrent((v) => !v)}
                placeholder="Enter current password"
                autoComplete="current-password"
                autoFocus
              />
            )}

            <PasswordInputField
              label="New password"
              value={newPassword}
              onChange={setNewPassword}
              visible={showNew}
              onToggleVisible={() => setShowNew((v) => !v)}
              placeholder="At least 6 characters"
              autoComplete="new-password"
              autoFocus={!requiresCurrentPassword}
            />

            <PasswordInputField
              label="Confirm new password"
              value={confirmPassword}
              onChange={setConfirmPassword}
              visible={showConfirm}
              onToggleVisible={() => setShowConfirm((v) => !v)}
              placeholder="Re-enter new password"
              autoComplete="new-password"
            />

            {!passwordsMatch && (
              <div style={{ ...feedbackRowStyle, color: "#f43f5e", marginTop: "-6px" }}>
                <AlertCircle size={14} strokeWidth={2.4} />
                <span>Passwords do not match</span>
              </div>
            )}

            <div style={footerActionsStyle}>
              <button
                type="button"
                onClick={() => !submitting && onClose?.()}
                disabled={submitting}
                style={secondaryBtnStyle}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                style={{
                  ...primaryBtnStyle,
                  opacity: submitting ? 0.6 : 1,
                  cursor: submitting ? "not-allowed" : "pointer"
                }}
              >
                {submitting ? "Updating..." : hasPassword ? "Update password" : "Set password"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body
  );
}

const PasswordInputField = ({
  label,
  value,
  onChange,
  visible,
  onToggleVisible,
  placeholder,
  autoComplete,
  autoFocus = false
}) => (
  <label style={labelStyle}>
    <span>{label}</span>
    <div style={inputShellStyle}>
      <input
        type={visible ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        maxLength={100}
        autoFocus={autoFocus}
        style={inputStyle}
      />
      <button
        type="button"
        onClick={onToggleVisible}
        style={eyeBtnStyle}
        aria-label={visible ? "Hide password" : "Show password"}
      >
        {visible ? (
          <EyeOff size={18} strokeWidth={2.1} color="#a1a1aa" />
        ) : (
          <Eye size={18} strokeWidth={2.1} color="#a1a1aa" />
        )}
      </button>
    </div>
  </label>
);

const backdropStyle = {
  position: "fixed",
  inset: 0,
  backgroundColor: "rgba(0, 0, 0, 0.34)",
  backdropFilter: "none",
  WebkitBackdropFilter: "none",
  zIndex: 100020,
  display: "flex",
  justifyContent: "center",
  overflowY: "auto"
};

const cardStyle = {
  width: "100%",
  maxWidth: "430px",
  backgroundColor: "#0e0f13",
  borderRadius: "24px",
  border: "1px solid rgba(255, 255, 255, 0.08)",
  padding: "22px",
  boxShadow: "0 12px 34px rgba(0, 0, 0, 0.34)",
  color: "#f4f4f5",
  height: "fit-content"
};

const headerStyle = {
  display: "flex",
  alignItems: "flex-start",
  justifyContent: "space-between",
  gap: "12px",
  marginBottom: "16px"
};

const headerIconBadgeStyle = {
  width: "40px",
  height: "40px",
  borderRadius: "50%",
  backgroundColor: "#16181e",
  border: "none",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0
};

const titleStyle = {
  margin: 0,
  fontFamily: "inherit",
  fontSize: "18px",
  fontWeight: "700",
  letterSpacing: "-0.02em",
  color: "#f4f4f5"
};

const closeBtnStyle = {
  width: "48px",
  height: "48px",
  marginTop: "-8px",
  marginRight: "-8px",
  borderRadius: "50%",
  border: "none",
  background: "transparent",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  flexShrink: 0
};

const formStyle = {
  display: "flex",
  flexDirection: "column",
  gap: "14px"
};

const labelStyle = {
  display: "flex",
  flexDirection: "column",
  gap: "7px",
  fontSize: "12.5px",
  fontWeight: "600",
  color: "#d1d5db"
};

const inputShellStyle = {
  display: "flex",
  alignItems: "center",
  gap: "8px",
  backgroundColor: "#16181e",
  border: "none",
  borderRadius: "9999px",
  padding: "0 16px",
  minHeight: "48px"
};

const inputStyle = {
  flex: 1,
  minWidth: 0,
  background: "transparent",
  border: "none",
  outline: "none",
  color: "#f4f4f5",
  fontSize: "15px",
  fontWeight: "500",
  padding: "11px 0"
};

const eyeBtnStyle = {
  background: "none",
  border: "none",
  cursor: "pointer",
  padding: "8px",
  marginRight: "-6px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center"
};

const feedbackRowStyle = {
  display: "flex",
  alignItems: "center",
  gap: "6px",
  fontSize: "12.5px",
  fontWeight: "600",
  marginTop: "6px"
};

const hintParagraphStyle = {
  margin: 0,
  fontSize: "12.5px",
  color: "#9ca3af",
  lineHeight: "1.45"
};

const errorBannerStyle = {
  display: "flex",
  alignItems: "center",
  gap: "8px",
  padding: "11px 14px",
  borderRadius: "14px",
  backgroundColor: "rgba(244, 63, 94, 0.14)",
  border: "none",
  color: "#fda4af",
  fontSize: "13px",
  fontWeight: "600",
  marginBottom: "14px"
};

const infoBannerStyle = {
  padding: "11px 14px",
  borderRadius: "14px",
  backgroundColor: "#14161b",
  border: "none",
  color: "#d1d5db",
  fontSize: "12.5px",
  lineHeight: "1.45"
};

const footerActionsStyle = {
  display: "flex",
  gap: "10px",
  marginTop: "4px"
};

const secondaryBtnStyle = {
  flex: 1,
  height: "48px",
  borderRadius: "9999px",
  border: "none",
  backgroundColor: "#16181e",
  color: "#e5e7eb",
  fontSize: "14.5px",
  fontWeight: "600",
  cursor: "pointer"
};

const primaryBtnStyle = {
  flex: 1.35,
  height: "48px",
  borderRadius: "9999px",
  border: "none",
  backgroundColor: "#f3f4f6",
  color: "#0a0b0d",
  fontSize: "14.5px",
  fontWeight: "700"
};
