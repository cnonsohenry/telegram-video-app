// Two-tier modal stacking registry:
// Tier 1 (1000220+) allocates monotonically so nested overlays (Comments -> Profile -> Story/DM/etc.) always stack in front.
// Tier 2 (2000100+) ensures action sheets, prompts, confirm dialogs, and toasts always stay above any Tier 1 overlay.
let currentOverlayZIndex = 1000220;

export function getNextOverlayZIndex() {
  currentOverlayZIndex += 2;
  return currentOverlayZIndex;
}

export const TIER2_Z = {
  COMMENT_LIGHTBOX: 2000050,
  LOGIN_PROMPT: 2000100,
  EMAIL_VERIFICATION: 2000120,
  POST_OPTIONS: 2000140,
  FULLSCREEN_EDIT: 2000150,
  REPORT_MODAL: 2000160,
  AUTH_MODAL: 2000180,
  SHARE_SHEET: 2000200,
  MEDIA_PICKER: 2000220,
  NATIVE_SELECT: 2000230,
  CONFIRM_DIALOG: 2000300,
  LEGAL_PAGES: 2000350,
  TOAST: 9999999
};
