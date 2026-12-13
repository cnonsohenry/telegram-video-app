/**
 * Lightweight, safe tactile haptic feedback helper.
 * Fires subtle micro-vibrations on Android/supporting browsers and safely no-ops on iOS/desktop.
 */
const HAPTIC_PATTERNS = {
  soft: 4,
  light: 7,
  medium: 12,
  success: [8, 36, 12],
  warning: [12, 30, 12],
};

export function triggerHaptic(type = "light") {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") {
    return;
  }
  try {
    const pattern = HAPTIC_PATTERNS[type] ?? HAPTIC_PATTERNS.light;
    navigator.vibrate(pattern);
  } catch (_) {}
}
