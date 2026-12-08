// Shared WhatsApp-inspired dark chat wallpaper, calm palette, stickers, and media helpers
// Used by both MessagesModal and CommentSectionModal for consistent chat aesthetics and features.

export const CHAT_QUICK_EMOJIS = ["❤️", "🔥", "😂", "😍", "🥵", "😘", "💯", "🙌"];

export const CHAT_STICKERS = [
  "🔥", "❤️‍🔥", "💋", "😍",
  "🥵", "😈", "💦", "🍑",
  "👀", "👑", "💯", "🎉",
  "🥂", "💸", "💅", "🌹"
];

export const CHAT_COLORS = {
  canvas: "#09090b",
  surface: "#111215",
  sheetBg: "#18181b",
  pillBg: "#27272a",
  headerBg: "rgba(9, 9, 11, 0.86)",
  headerBorder: "rgba(255, 255, 255, 0.05)",
  ownBubble: "#0d4f43",
  otherBubble: "#18181b",
  composerBg: "rgba(24, 24, 27, 0.9)",
  trayBg: "#14161c",
  tealAccent: "#2dd4bf",
  tealPill: "#14b8a6",
  champagneAccent: "#d4d4d8",
  lightActionBg: "#e4e4e7",
  lightActionInk: "#09090b"
};

const CHAT_DOODLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="380" height="380" viewBox="0 0 380 380" fill="none" stroke="rgba(255,255,255,0.032)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round">
  <!-- Large & medium illustrations -->
  <g transform="translate(26 24) rotate(-14)">
    <circle cx="16" cy="16" r="9"/>
    <ellipse cx="16" cy="16" rx="20" ry="6" transform="rotate(-22 16 16)"/>
  </g>
  <g transform="translate(96 18) rotate(12)">
    <rect x="2" y="6" width="26" height="19" rx="4"/>
    <path d="M8 6l2-4h10l2 4"/>
    <circle cx="15" cy="15.5" r="4.5"/>
    <circle cx="22.5" cy="10.5" r="1"/>
  </g>
  <g transform="translate(168 22) rotate(-8)">
    <path d="M4 12c0-6 6-10 14-10s14 4 14 10-6 10-14 10h-4l-7 5v-5.5C5.2 19.6 4 16 4 12z"/>
    <circle cx="12" cy="12" r="1.2" fill="rgba(255,255,255,0.032)"/>
    <circle cx="18" cy="12" r="1.2" fill="rgba(255,255,255,0.032)"/>
    <circle cx="24" cy="12" r="1.2" fill="rgba(255,255,255,0.032)"/>
  </g>
  <g transform="translate(248 20) rotate(18)">
    <path d="M4 13l18-7v18l-18-7v-4z"/>
    <path d="M8 19l2 8h4l-1-6.5"/>
    <path d="M26 11c2 2 2 6 0 8"/>
  </g>
  <g transform="translate(318 24) rotate(-18)">
    <path d="M5 10l9-8 9 8v15H5V10z"/>
    <rect x="10" y="15" width="8" height="10" rx="1"/>
    <path d="M2 12l12-10 12 10"/>
  </g>

  <g transform="translate(18 96) rotate(15)">
    <rect x="4" y="4" width="24" height="24" rx="5"/>
    <circle cx="11" cy="13" r="1.5"/>
    <circle cx="21" cy="13" r="1.5"/>
    <path d="M10 19c2 3 10 3 12 0"/>
  </g>
  <g transform="translate(88 86) rotate(-16)">
    <path d="M6 20V8a10 10 0 0 1 20 0v12"/>
    <rect x="2" y="16" width="5" height="9" rx="2"/>
    <rect x="25" y="16" width="5" height="9" rx="2"/>
  </g>
  <g transform="translate(160 88) rotate(22)">
    <path d="M3 12l24-9-7 23-5-9-12-5z"/>
    <path d="M27 3L15 17"/>
  </g>
  <g transform="translate(232 90) rotate(-12)">
    <rect x="3" y="8" width="26" height="18" rx="3"/>
    <path d="M3 13h26M8 8l4 5M16 8l4 5M24 8l3 4"/>
    <polygon points="13,17 20,20 13,23"/>
  </g>
  <g transform="translate(316 96) rotate(14)">
    <path d="M15 4l3.5 7 7.5 1-5.5 5.4 1.3 7.6-6.8-3.6-6.8 3.6 1.3-7.6L4 12l7.5-1z"/>
  </g>

  <g transform="translate(20 172) rotate(-20)">
    <path d="M14 2c4 6 9 9 9 15a9 9 0 1 1-18 0c0-4 2.5-7.5 5-10 0 3 2 4 3 4-1-3 0-6 1-9z"/>
  </g>
  <g transform="translate(86 164) rotate(8)">
    <rect x="5" y="11" width="20" height="15" rx="3"/>
    <path d="M9 11V7a6 6 0 0 1 12 0v4"/>
    <circle cx="15" cy="18.5" r="1.8"/>
  </g>
  <g transform="translate(154 156) rotate(-15)">
    <path d="M4 10h22v10a9 9 0 0 1-18 0V10z"/>
    <path d="M26 12h3a3 3 0 0 1 0 6h-3"/>
    <path d="M10 4c-1 2 1 3 0 5M16 3c-1 2 1 3 0 5M22 4c-1 2 1 3 0 5"/>
  </g>
  <g transform="translate(238 164) rotate(24)">
    <polygon points="14,2 25,10 14,27 3,10"/>
    <path d="M3 10h22M14 2l-4 8 4 17 4-17-4-8z"/>
  </g>
  <g transform="translate(312 170) rotate(-10)">
    <circle cx="15" cy="15" r="12"/>
    <ellipse cx="15" cy="15" rx="5.5" ry="12"/>
    <path d="M3 15h24M5 9.5h20M5 20.5h20"/>
  </g>

  <g transform="translate(24 246) rotate(12)">
    <path d="M10 22V7l14-4v15"/>
    <circle cx="7" cy="22" r="3.5"/>
    <circle cx="21" cy="18" r="3.5"/>
  </g>
  <g transform="translate(94 242) rotate(-22)">
    <path d="M4 6l8 16 14-8"/>
    <path d="M12 22v6M8 28h8"/>
    <circle cx="20" cy="7" r="3"/>
  </g>
  <g transform="translate(166 244) rotate(16)">
    <path d="M5 17l3-9 6 5 6-5 3 9H5z"/>
    <path d="M5 21h18"/>
  </g>
  <g transform="translate(244 238) rotate(-14)">
    <rect x="4" y="10" width="22" height="16" rx="2"/>
    <path d="M2 10h26v4H2zM15 10v16"/>
    <path d="M15 10c-2-5-7-5-7-2s4 2 7 2c3 0 7 1 7-2s-5-3-7 2"/>
  </g>
  <g transform="translate(318 244) rotate(20)">
    <path d="M14 3l4 10 9 2-7 6 2 9-8-5-8 5 2-9-7-6 9-2z" opacity="0.9"/>
  </g>

  <g transform="translate(22 318) rotate(-10)">
    <circle cx="14" cy="14" r="11"/>
    <circle cx="14" cy="14" r="3.5"/>
    <circle cx="14" cy="14" r="7" stroke-dasharray="3 3"/>
  </g>
  <g transform="translate(96 316) rotate(16)">
    <path d="M15 3l3 9h9l-7 5 2.5 9-7.5-5.5L7.5 26 10 17 3 12h9z"/>
  </g>
  <g transform="translate(168 318) rotate(-18)">
    <path d="M16 4c-5 0-8 4-8 8 0 6 8 13 8 13s8-7 8-13c0-4-3-8-8-8z"/>
    <circle cx="16" cy="12" r="2.8"/>
  </g>
  <g transform="translate(242 320) rotate(10)">
    <path d="M6 15h6l5-9 4 17 4-8h6"/>
  </g>
  <g transform="translate(314 318) rotate(-24)">
    <path d="M7 10a10 10 0 0 1 16 12 9 9 0 1 1-16-12z"/>
  </g>

  <!-- Medium-small accents filling in intermediate pockets -->
  <g transform="translate(64 46) rotate(24)"><path d="M6 12C2 8 2 2 6 2c2 0 4 2 4 3 0-1 2-3 4-3 4 0 4 6 0 10l-4 3-4-3z"/></g>
  <g transform="translate(142 54) rotate(-20)"><path d="M8 1L2 10h6l-2 7 7-9H7l1-7z"/></g>
  <g transform="translate(214 52) rotate(14)"><path d="M8 1v14M1 8h14" stroke-dasharray="2 2"/><circle cx="8" cy="8" r="3"/></g>
  <g transform="translate(288 54) rotate(-12)"><path d="M2 8a6 6 0 0 1 12 0c0 4-6 8-6 8S2 12 2 8z"/><circle cx="8" cy="7" r="1.5"/></g>
  <g transform="translate(352 60) rotate(28)"><path d="M7 1L5 6 0 7l5 2 2 5 2-5 5-2-5-1-2-5z"/></g>

  <g transform="translate(58 130) rotate(-14)"><path d="M2 10c2-5 8-5 10 0s8 5 10 0"/></g>
  <g transform="translate(132 128) rotate(30)"><polygon points="7,1 13,12 1,12"/></g>
  <g transform="translate(206 130) rotate(-26)"><circle cx="7" cy="7" r="5.5"/><path d="M4.5 7.5l2 2 3.5-4"/></g>
  <g transform="translate(280 128) rotate(12)"><path d="M4 12a8 8 0 0 1 11-7"/><path d="M12 16a8 8 0 0 0-8-8"/></g>
  <g transform="translate(352 134) rotate(-18)"><path d="M6 1v10M1 6h10"/></g>

  <g transform="translate(58 206) rotate(16)"><rect x="2" y="4" width="12" height="9" rx="2"/><path d="M5 4V2M11 4V2M2 8h12"/></g>
  <g transform="translate(132 204) rotate(-18)"><path d="M10 3a7 7 0 1 0 6 10 5.5 5.5 0 0 1-6-10z"/></g>
  <g transform="translate(204 206) rotate(22)"><path d="M2 12l5-5 4 4 6-7"/></g>
  <g transform="translate(278 204) rotate(-25)"><path d="M6 1c2 3 4 4 4 7a4 4 0 1 1-8 0c0-3 2-4 4-7z"/></g>
  <g transform="translate(350 208) rotate(12)"><circle cx="7" cy="7" r="5"/><circle cx="7" cy="7" r="1.5"/></g>

  <g transform="translate(60 282) rotate(-16)"><path d="M7 1l2 5 5 1-3.5 3.5.8 5-4.3-2.5-4.3 2.5.8-5L0 7l5-1z"/></g>
  <g transform="translate(136 284) rotate(18)"><path d="M2 7h12M8 1v12" transform="rotate(45 8 7)"/></g>
  <g transform="translate(210 280) rotate(-12)"><path d="M2 12c0-4 3-7 7-7s7 3 7 7c0 2-1 4-3 5l-4 3v-3c-4 0-7-2-7-5z"/></g>
  <g transform="translate(284 282) rotate(20)"><path d="M3 10l9-8 3 9-12-1z"/></g>
  <g transform="translate(352 286) rotate(-22)"><path d="M6 12C2 9 2 4 6 4c1.5 0 3 1.5 3 2.5 0-1 1.5-2.5 3-2.5 4 0 4 5 0 8l-3 2.5-3-2.5z"/></g>

  <g transform="translate(62 350) rotate(12)"><path d="M2 8c2-4 5-4 7 0s5 4 7 0"/></g>
  <g transform="translate(136 352) rotate(-15)"><polygon points="6,1 11,6 6,11 1,6"/></g>
  <g transform="translate(212 350) rotate(24)"><circle cx="6" cy="6" r="4.5"/><path d="M10.5 6h2M0 6h2M6 0v2M6 10v2"/></g>
  <g transform="translate(286 352) rotate(-20)"><path d="M2 10V4l8-2v6"/><circle cx="2" cy="10" r="1.8"/><circle cx="10" cy="8" r="1.8"/></g>
  <g transform="translate(350 354) rotate(14)"><path d="M6 1v10M1 6h10"/></g>

  <!-- Micro gap-fillers -->
  <circle cx="14" cy="62" r="2"/>
  <circle cx="74" cy="16" r="1.6" fill="rgba(255,255,255,0.032)"/>
  <circle cx="138" cy="16" r="2.2"/>
  <circle cx="222" cy="14" r="1.5" fill="rgba(255,255,255,0.032)"/>
  <circle cx="296" cy="18" r="2.3"/>
  <circle cx="366" cy="16" r="1.5"/>
  <path d="M48 76l2 4 4 1-3 3 .6 4-3.6-2-3.6 2 .6-4-3-3 4-1z"/>
  <path d="M122 68c2-2 5 0 3 3s-4 1-2-1" />
  <circle cx="196" cy="66" r="2.5"/>
  <path d="M266 64l3 5h-6z"/>
  <circle cx="338" cy="68" r="1.8" fill="rgba(255,255,255,0.032)"/>
  <circle cx="12" cy="138" r="2.4"/>
  <circle cx="76" cy="112" r="1.5" fill="rgba(255,255,255,0.032)"/>
  <path d="M114 148l2.5 5 2.5-5"/>
  <circle cx="194" cy="112" r="2"/>
  <path d="M262 114l4 4m0-4l-4 4"/>
  <circle cx="302" cy="152" r="1.8" fill="rgba(255,255,255,0.032)"/>
  <circle cx="368" cy="114" r="2.2"/>
  <path d="M44 152l3-3 3 3"/>
  <circle cx="80" cy="186" r="2"/>
  <circle cx="148" cy="196" r="1.6" fill="rgba(255,255,255,0.032)"/>
  <path d="M222 186l4 2-4 2z"/>
  <circle cx="298" cy="188" r="2.4"/>
  <circle cx="368" cy="186" r="1.5" fill="rgba(255,255,255,0.032)"/>
  <circle cx="14" cy="222" r="2"/>
  <path d="M84 226l3-5 3 5"/>
  <circle cx="152" cy="226" r="2.2"/>
  <path d="M228 222c2-3 5-1 3 2"/>
  <circle cx="302" cy="224" r="1.6" fill="rgba(255,255,255,0.032)"/>
  <circle cx="368" cy="236" r="2"/>
  <circle cx="16" cy="296" r="1.6" fill="rgba(255,255,255,0.032)"/>
  <circle cx="84" cy="300" r="2.3"/>
  <path d="M156 300l2-4 2 4 4 1-3 2.5.6 3.5-3.6-1.8-3.6 1.8.6-3.5-3-2.5 4-1z"/>
  <circle cx="228" cy="302" r="1.8"/>
  <path d="M300 302l3 3m0-3l-3 3"/>
  <circle cx="368" cy="304" r="2.4"/>
  <circle cx="14" cy="364" r="2"/>
  <path d="M90 366l4 2-2 4z"/>
  <circle cx="156" cy="368" r="1.6" fill="rgba(255,255,255,0.032)"/>
  <circle cx="232" cy="368" r="2.2"/>
  <path d="M304 366l2.5-4 2.5 4"/>
  <circle cx="366" cy="366" r="1.8"/>
  <path d="M52 104c1.5-1.5 3.5 0 2.5 2s-3 1.5-2-.5"/>
  <path d="M188 148l2 4 4 1-3 2.5.5 3.5-3.5-1.8-3.5 1.8.5-3.5-3-2.5 4-1z"/>
  <circle cx="266" cy="148" r="1.6" fill="rgba(255,255,255,0.032)"/>
  <path d="M54 242l3 3m0-3l-3 3"/>
  <circle cx="122" cy="264" r="1.8"/>
  <circle cx="200" cy="264" r="1.5" fill="rgba(255,255,255,0.032)"/>
  <path d="M272 264c2-2 4 0 2.5 2.5"/>
  <circle cx="342" cy="264" r="2.2"/>
</svg>`;

export const CHAT_DOODLE_WALLPAPER = `url("data:image/svg+xml,${encodeURIComponent(CHAT_DOODLE_SVG)}")`;

/** Downscales large photos client-side before uploading to R2 for snappy previews. */
export async function compressChatImage(file, maxDim = 1280, quality = 0.82) {
  if (!file || !String(file.type || "").startsWith("image/") || file.type === "image/gif") {
    return file;
  }
  try {
    let source = null;
    let width = 0;
    let height = 0;
    if (typeof createImageBitmap === "function") {
      source = await createImageBitmap(file);
      width = source.width;
      height = source.height;
    } else {
      const objUrl = URL.createObjectURL(file);
      try {
        source = await new Promise((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = reject;
          img.src = objUrl;
        });
        width = source.naturalWidth || source.width;
        height = source.naturalHeight || source.height;
      } finally {
        URL.revokeObjectURL(objUrl);
      }
    }

    if (!width || !height) return file;
    const scale = Math.min(1, maxDim / Math.max(width, height));
    if (scale === 1 && file.size <= 220 * 1024) {
      if (typeof source.close === "function") source.close();
      return file;
    }

    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(source, 0, 0, targetW, targetH);
    if (typeof source.close === "function") source.close();

    const outType = file.type === "image/webp" ? "image/webp" : "image/jpeg";
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, outType, quality));
    if (!blob || (blob.size >= file.size && scale === 1)) return file;
    const baseName = String(file.name || "photo").replace(/\.[^.]+$/, "");
    const ext = outType === "image/webp" ? "webp" : "jpg";
    return new File([blob], `${baseName}.${ext}`, { type: outType });
  } catch (_) {
    return file;
  }
}

/** Preloads an uploaded image URL so optimistic object URLs swap without flicker. */
export function preloadChatImage(url, timeoutMs = 2400) {
  return new Promise((resolve) => {
    if (!url) {
      resolve();
      return;
    }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    const timer = setTimeout(finish, timeoutMs);
    const img = new Image();
    img.referrerPolicy = "origin";
    img.onload = () => {
      clearTimeout(timer);
      finish();
    };
    img.onerror = () => {
      clearTimeout(timer);
      finish();
    };
    img.src = url;
  });
}
