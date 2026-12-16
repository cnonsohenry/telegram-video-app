/* =======================================================
   Frontend Utility: Direct 1-Tap Native OS Media Picker
   Opens device gallery / file selector synchronously inside
   a user tap (100% iOS Safari, Android Chrome & Desktop safe)
   File: frontend/src/utils/directMediaPicker.js
======================================================= */

export const VIDEO_ACCEPT =
  "video/mp4,video/quicktime,video/webm,video/x-m4v,video/x-matroska,.mp4,.mov,.webm,.m4v,.mkv,video/*";

export const STORY_MEDIA_ACCEPT =
  "image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm,video/x-m4v,video/x-matroska,.jpg,.jpeg,.png,.webp,.mp4,.mov,.webm,.m4v,.mkv,image/*,video/*";

let sharedInputEl = null;

function getSharedFileInput() {
  if (typeof document === "undefined") return null;
  if (!sharedInputEl || !document.body.contains(sharedInputEl)) {
    const input = document.createElement("input");
    input.type = "file";
    input.tabIndex = -1;
    input.setAttribute("aria-hidden", "true");
    input.style.position = "fixed";
    input.style.left = "-9999px";
    input.style.top = "-9999px";
    input.style.width = "1px";
    input.style.height = "1px";
    input.style.opacity = "0";
    input.style.pointerEvents = "none";
    document.body.appendChild(input);
    sharedInputEl = input;
  }
  return sharedInputEl;
}

/**
 * Synchronously triggers the native OS media gallery / file selector inside a click handler.
 * Must be called directly inside an onClick / user gesture so iOS Safari never blocks it.
 */
export function openDirectMediaPicker({ accept = VIDEO_ACCEPT, onFileSelected } = {}) {
  const input = getSharedFileInput();
  if (!input) return false;

  input.accept = accept;
  input.multiple = false;
  input.removeAttribute("capture");
  input.value = "";

  input.onchange = (e) => {
    const file = e.target?.files?.[0] || null;
    input.value = "";
    input.onchange = null;
    if (file && typeof onFileSelected === "function") {
      onFileSelected(file);
    }
  };

  try {
    input.click();
    return true;
  } catch (err) {
    console.warn("[DIRECT PICKER] Native click fallback:", err);
    return false;
  }
}

export function pickVideoFileDirectly(onFileSelected) {
  return openDirectMediaPicker({ accept: VIDEO_ACCEPT, onFileSelected });
}

export function pickStoryMediaDirectly(onFileSelected) {
  return openDirectMediaPicker({ accept: STORY_MEDIA_ACCEPT, onFileSelected });
}
