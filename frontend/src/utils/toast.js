// Global App-Native Toast, Confirmation, Share Sheet, and Prompt Utility

export function showToast(message, type = "info", duration = 3200, options = {}) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("showAppToast", {
        detail: {
          message,
          type,
          duration,
          actionLabel: options?.actionLabel || null,
          onAction: typeof options?.onAction === "function" ? options.onAction : null
        }
      })
    );
  }
}

export function promptLogin(action = "continue", options = null) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("openLoginPrompt", {
        detail: {
          action,
          ...(options && typeof options === "object" ? options : {})
        }
      })
    );
  }
}

export function promptEmailVerification({ reason = "download", email = "", onVerified = null } = {}) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("openEmailVerification", {
        detail: { reason, email, onVerified }
      })
    );
  }
}

export function showConfirm({
  title = "Confirm action",
  message = "",
  confirmText = "Confirm",
  cancelText = "Cancel",
  destructive = false,
  danger = false
} = {}) {
  if (typeof window === "undefined") {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    window.dispatchEvent(
      new CustomEvent("openConfirmDialog", {
        detail: {
          title,
          message,
          confirmText,
          cancelText,
          destructive: Boolean(destructive || danger),
          resolve
        }
      })
    );
  });
}

export function openShareSheet(payload = {}) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("openShareSheet", {
        detail: payload
      })
    );
  }
}

export function openFeedbackSheet({ category = "other", summary = "", context = null } = {}) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("openFeedbackSheet", {
        detail: { category, summary, context }
      })
    );
  }
}

export async function copyToClipboard(text, successMsg = "Copied to clipboard!") {
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      showToast(successMsg, "success");
      return true;
    }
  } catch {
    // Fallback to textarea copy below
  }

  // Fallback for non-HTTPS or older browsers
  try {
    const textArea = document.createElement("textarea");
    textArea.value = text;
    textArea.style.position = "fixed";
    textArea.style.left = "-9999px";
    textArea.style.top = "-9999px";
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    document.execCommand("copy");
    document.body.removeChild(textArea);
    showToast(successMsg, "success");
    return true;
  } catch {
    showToast("Failed to copy link", "error");
    return false;
  }
}
