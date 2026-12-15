/* =======================================================
   Frontend Utility: Media Studio Filters, Canvas Compositor & Baking
   File: frontend/src/utils/mediaStudioCanvas.js
======================================================= */

export const STUDIO_FILTERS = [
  { id: "none", label: "Original", css: "", previewTint: "linear-gradient(135deg, #27272a, #18181b)" },
  { id: "vivid", label: "Vivid", css: "brightness(1.04) contrast(1.16) saturate(1.38)", previewTint: "linear-gradient(135deg, #f43f5e, #f59e0b)" },
  { id: "warm", label: "Lagos Glow", css: "brightness(1.04) contrast(1.06) saturate(1.18) sepia(0.18)", previewTint: "linear-gradient(135deg, #fb923c, #b45309)" },
  { id: "cool", label: "Ice", css: "contrast(1.08) saturate(1.05) hue-rotate(-10deg)", previewTint: "linear-gradient(135deg, #38bdf8, #1d4ed8)" },
  { id: "cinema", label: "Cinema", css: "brightness(0.96) contrast(1.24) saturate(0.88)", previewTint: "linear-gradient(135deg, #0f766e, #18181b)" },
  { id: "noir", label: "Noir", css: "grayscale(1) contrast(1.32)", previewTint: "linear-gradient(135deg, #52525b, #09090b)" },
  { id: "vintage", label: "Retro", css: "brightness(1.04) contrast(0.94) saturate(0.78) sepia(0.26)", previewTint: "linear-gradient(135deg, #a16207, #44403c)" },
  { id: "golden", label: "Golden", css: "brightness(1.06) contrast(1.12) saturate(1.24) sepia(0.24)", previewTint: "linear-gradient(135deg, #facc15, #d97706)" },
  { id: "rose", label: "Velvet", css: "brightness(1.02) contrast(1.06) saturate(1.18) sepia(0.12) hue-rotate(-8deg)", previewTint: "linear-gradient(135deg, #ec4899, #881337)" }
];

export const TEXT_FONTS = [
  { id: "modern", label: "Modern", family: "'Inter', system-ui, -apple-system, sans-serif", weight: 800 },
  { id: "classic", label: "Classic", family: "'Montserrat', 'Inter', sans-serif", weight: 900 },
  { id: "serif", label: "Editorial", family: "Georgia, 'Times New Roman', serif", weight: 700 },
  { id: "mono", label: "Typewriter", family: "'JetBrains Mono', ui-monospace, monospace", weight: 700 },
  { id: "neon", label: "Neon", family: "'Trebuchet MS', 'Inter', sans-serif", weight: 800 }
];

export const TEXT_BG_MODES = [
  { id: "solid", label: "Solid" },
  { id: "frosted", label: "Glass" },
  { id: "outline", label: "Outline" },
  { id: "none", label: "Clean" }
];

export const TEXT_COLORS = [
  "#ffffff",
  "#111111",
  "#f43f5e",
  "#facc15",
  "#22c55e",
  "#38bdf8",
  "#a855f7",
  "#fb923c",
  "#ec4899",
  "#14b8a6"
];

export const CAPTION_STYLES = [
  { id: "classic", label: "Classic" },
  { id: "pop", label: "Bold Pop" },
  { id: "cinema", label: "Cinema" },
  { id: "minimal", label: "Minimal" }
];

export const ASPECT_OPTIONS = [
  { id: "original", label: "Original", ratio: null },
  { id: "9:16", label: "9:16", ratio: 9 / 16 },
  { id: "4:5", label: "4:5", ratio: 4 / 5 },
  { id: "1:1", label: "1:1", ratio: 1 },
  { id: "16:9", label: "16:9", ratio: 16 / 9 }
];

export const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2];

export const QUICK_EMOJIS = [
  "🔥", "😍", "✨", "👑", "💎", "🍑", "💦", "😈",
  "👀", "⚡", "🎶", "❤️", "🎉", "🥂", "💸", "🇳🇬"
];

export function createDefaultStudioState({ duration = 0 } = {}) {
  const safeDur = Number.isFinite(Number(duration)) && Number(duration) > 0 ? Number(duration) : 0;
  return {
    trimStart: 0,
    trimEnd: safeDur,
    sourceDuration: safeDur,
    photoDuration: 10,
    speed: 1,
    rotate: 0,
    flipH: false,
    aspect: "original",
    filterPreset: "none",
    adjustments: {
      brightness: 0,
      contrast: 0,
      saturation: 0,
      warmth: 0,
      vignette: 0
    },
    audio: {
      trackId: "",
      title: "",
      artist: "",
      startSec: 0,
      originalVolume: 1,
      musicVolume: 0.72,
      muteOriginal: false
    },
    textLayers: [],
    stickers: [],
    captions: [],
    captionStyle: "classic",
    captionPosition: "bottom",
    coverTime: null
  };
}

/**
 * Computes a combined CSS filter string matching the selected preset + fine adjustments.
 */
export function buildCssFilterString(filterPreset = "none", adjustments = {}) {
  const preset = STUDIO_FILTERS.find((f) => f.id === filterPreset);
  const parts = [];
  if (preset?.css) parts.push(preset.css);

  const b = Number(adjustments?.brightness || 0);
  const c = Number(adjustments?.contrast || 0);
  const s = Number(adjustments?.saturation || 0);
  const w = Number(adjustments?.warmth || 0);

  if (Math.abs(b) >= 1) parts.push(`brightness(${(1 + b / 100).toFixed(2)})`);
  if (Math.abs(c) >= 1) parts.push(`contrast(${(1 + c / 100).toFixed(2)})`);
  if (Math.abs(s) >= 1) parts.push(`saturate(${Math.max(0, 1 + s / 100).toFixed(2)})`);
  if (w > 2) parts.push(`sepia(${(w / 140).toFixed(2)})`);
  else if (w < -2) parts.push(`hue-rotate(${Math.round(w * 0.4)}deg)`);

  return parts.join(" ") || "none";
}

export function getEffectiveVignette(filterPreset = "none", adjustments = {}) {
  const presetVig = { cinema: 0.35, noir: 0.32, vintage: 0.38, golden: 0.18, rose: 0.15, warm: 0.12, cool: 0.08 }[filterPreset] || 0;
  const userVig = Math.max(0, Math.min(100, Number(adjustments?.vignette || 0))) / 100;
  return Math.min(0.85, presetVig + userVig * 0.65);
}

export function hasStaticOverlayLayers(state) {
  if (!state) return false;
  const texts = Array.isArray(state.textLayers) ? state.textLayers.filter((t) => String(t?.text || "").trim()) : [];
  const stickers = Array.isArray(state.stickers) ? state.stickers : [];
  return texts.length > 0 || stickers.length > 0;
}

export function hasActiveStudioEdits(state, { mediaType = "video" } = {}) {
  if (!state) return false;
  if (hasStaticOverlayLayers(state)) return true;

  const srcDur = Number(state.sourceDuration || 0);
  const trimStart = Number(state.trimStart || 0);
  const trimEnd = Number(state.trimEnd || 0);
  if (mediaType === "video") {
    if (trimStart > 0.15) return true;
    if (srcDur > 0 && trimEnd > 0 && trimEnd < srcDur - 0.2) return true;
    if (Math.abs(Number(state.speed || 1) - 1) >= 0.04) return true;
  }

  if ((Number(state.rotate || 0) % 360) !== 0) return true;
  if (state.flipH) return true;
  if (state.aspect && state.aspect !== "original") return true;
  if (state.filterPreset && state.filterPreset !== "none") return true;

  const adj = state.adjustments || {};
  if (
    Math.abs(Number(adj.brightness || 0)) >= 2 ||
    Math.abs(Number(adj.contrast || 0)) >= 2 ||
    Math.abs(Number(adj.saturation || 0)) >= 2 ||
    Math.abs(Number(adj.warmth || 0)) >= 2 ||
    Math.abs(Number(adj.vignette || 0)) >= 2
  ) {
    return true;
  }

  const audio = state.audio || {};
  if (audio.trackId && String(audio.trackId).trim()) return true;
  if (mediaType === "video" && (audio.muteOriginal || Math.abs(Number(audio.originalVolume ?? 1) - 1) >= 0.05)) {
    return true;
  }

  if (Array.isArray(state.captions) && state.captions.some((c) => String(c?.text || "").trim())) {
    return true;
  }

  return false;
}

/**
 * Strips client-only UI metadata into the clean payload sent to /api/studio/render.
 */
export function serializeStudioEditsForServer(state) {
  if (!state) return null;
  const srcDur = Number(state.sourceDuration || 0);
  const trimStart = Math.max(0, Number(state.trimStart || 0));
  const trimEnd = Number(state.trimEnd || 0) > trimStart + 0.5 ? Number(state.trimEnd) : (srcDur > 0 ? srcDur : null);
  return {
    trimStart,
    trimEnd,
    sourceDuration: srcDur,
    photoDuration: Math.max(3, Math.min(30, Number(state.photoDuration || 10))),
    speed: Math.max(0.5, Math.min(2, Number(state.speed || 1))),
    rotate: ((Number(state.rotate || 0) % 360) + 360) % 360,
    flipH: Boolean(state.flipH),
    aspect: state.aspect || "original",
    filterPreset: state.filterPreset || "none",
    adjustments: {
      brightness: Number(state.adjustments?.brightness || 0),
      contrast: Number(state.adjustments?.contrast || 0),
      saturation: Number(state.adjustments?.saturation || 0),
      warmth: Number(state.adjustments?.warmth || 0),
      vignette: Number(state.adjustments?.vignette || 0)
    },
    audio: {
      trackId: state.audio?.trackId || "",
      startSec: Math.max(0, Number(state.audio?.startSec || 0)),
      originalVolume: Math.max(0, Math.min(1.5, Number(state.audio?.originalVolume ?? 1))),
      musicVolume: Math.max(0, Math.min(1.5, Number(state.audio?.musicVolume ?? 0.72))),
      muteOriginal: Boolean(state.audio?.muteOriginal)
    },
    captions: (Array.isArray(state.captions) ? state.captions : [])
      .filter((c) => c && String(c.text || "").trim())
      .map((c) => ({
        start: Math.max(0, Number(c.start || 0)),
        end: Math.max(Number(c.start || 0) + 0.3, Number(c.end || Number(c.start || 0) + 2.5)),
        text: String(c.text).trim().slice(0, 140)
      })),
    captionStyle: state.captionStyle || "classic",
    captionPosition: state.captionPosition || "bottom",
    coverTime: state.coverTime !== null && state.coverTime !== undefined ? Number(state.coverTime) : null
  };
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapCanvasText(ctx, text, maxWidth) {
  const paragraphs = String(text || "").split("\n");
  const lines = [];
  for (const para of paragraphs) {
    const words = para.split(" ");
    let cur = "";
    for (const w of words) {
      const test = cur ? `${cur} ${w}` : w;
      if (ctx.measureText(test).width > maxWidth && cur) {
        lines.push(cur);
        cur = w;
      } else {
        cur = test;
      }
    }
    if (cur) lines.push(cur);
  }
  return lines.length ? lines : [""];
}

/**
 * Draws all Text Layers & Stickers onto a Canvas 2D context (pixel-exact WYSIWYG!).
 */
export function drawOverlaysOnContext(ctx, width, height, { textLayers = [], stickers = [], captions = [], captionStyle = "classic", captionPosition = "bottom", currentTime = null } = {}) {
  const baseUnit = Math.min(width, height);

  // 1. Draw Stickers
  for (const st of stickers || []) {
    ctx.save();
    const cx = (Number(st.x ?? 50) / 100) * width;
    const cy = (Number(st.y ?? 45) / 100) * height;
    const scale = Math.max(0.4, Math.min(3, Number(st.scale || 1)));
    const rotRad = ((Number(st.rotation || 0)) * Math.PI) / 180;

    ctx.translate(cx, cy);
    ctx.rotate(rotRad);
    ctx.scale(scale, scale);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    if (st.kind === "emoji") {
      const fontSize = Math.round(baseUnit * 0.13);
      ctx.font = `${fontSize}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
      ctx.shadowColor = "rgba(0,0,0,0.35)";
      ctx.shadowBlur = Math.round(baseUnit * 0.015);
      ctx.fillText(st.emoji || st.text || "🔥", 0, 0);
    } else {
      const label = String(st.text || "").trim();
      if (label) {
        const fontSize = Math.round(baseUnit * 0.042);
        ctx.font = `800 ${fontSize}px 'Inter', system-ui, sans-serif`;
        const textWidth = ctx.measureText(label).width;
        const padX = Math.round(fontSize * 0.85);
        const padY = Math.round(fontSize * 0.48);
        const boxW = textWidth + padX * 2;
        const boxH = fontSize + padY * 2;
        const radius = Math.round(boxH * 0.48);

        let bg = "rgba(24, 24, 27, 0.82)";
        let fg = "#ffffff";
        let border = "rgba(255,255,255,0.2)";

        if (st.kind === "vip") {
          const grad = ctx.createLinearGradient(-boxW / 2, 0, boxW / 2, 0);
          grad.addColorStop(0, "#e11d48");
          grad.addColorStop(1, "#f43f5e");
          bg = grad;
          fg = "#ffffff";
          border = "rgba(255,255,255,0.35)";
        } else if (st.kind === "mention") {
          const grad = ctx.createLinearGradient(-boxW / 2, 0, boxW / 2, 0);
          grad.addColorStop(0, "#f97316");
          grad.addColorStop(1, "#ec4899");
          bg = grad;
          fg = "#ffffff";
          border = "rgba(255,255,255,0.3)";
        } else if (st.kind === "location") {
          bg = "rgba(255, 255, 255, 0.94)";
          fg = "#09090b";
          border = "rgba(0,0,0,0.1)";
        } else if (st.kind === "hashtag") {
          bg = "rgba(15, 23, 42, 0.85)";
          fg = "#38bdf8";
          border = "rgba(56, 189, 248, 0.45)";
        } else if (st.kind === "music") {
          bg = "rgba(9, 9, 11, 0.86)";
          fg = "#f4f4f5";
          border = "rgba(244, 63, 94, 0.55)";
        } else if (st.kind === "time") {
          bg = "rgba(24, 24, 27, 0.78)";
          fg = "#fafafa";
          border = "rgba(255,255,255,0.28)";
        }

        ctx.shadowColor = "rgba(0,0,0,0.35)";
        ctx.shadowBlur = Math.round(baseUnit * 0.02);
        ctx.shadowOffsetY = Math.round(baseUnit * 0.008);
        drawRoundedRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, radius);
        ctx.fillStyle = bg;
        ctx.fill();

        ctx.shadowColor = "transparent";
        ctx.lineWidth = Math.max(2, Math.round(baseUnit * 0.003));
        ctx.strokeStyle = border;
        ctx.stroke();

        ctx.fillStyle = fg;
        ctx.fillText(label, 0, 1);
      }
    }
    ctx.restore();
  }

  // 2. Draw Text Layers
  for (const layer of textLayers || []) {
    const content = String(layer?.text || "").trim();
    if (!content) continue;
    ctx.save();
    const cx = (Number(layer.x ?? 50) / 100) * width;
    const cy = (Number(layer.y ?? 50) / 100) * height;
    const scale = Math.max(0.4, Math.min(3, Number(layer.scale || 1)));
    const rotRad = ((Number(layer.rotation || 0)) * Math.PI) / 180;
    const fontMeta = TEXT_FONTS.find((f) => f.id === layer.font) || TEXT_FONTS[0];
    const fontSize = Math.round(baseUnit * 0.056);

    ctx.translate(cx, cy);
    ctx.rotate(rotRad);
    ctx.scale(scale, scale);
    ctx.font = `${fontMeta.weight} ${fontSize}px ${fontMeta.family}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    const maxLineW = width * 0.78;
    const lines = wrapCanvasText(ctx, content, maxLineW);
    const lineH = Math.round(fontSize * 1.24);
    const maxMeasuredW = Math.max(...lines.map((l) => ctx.measureText(l).width), fontSize);
    const totalH = lines.length * lineH;

    const color = layer.color || "#ffffff";
    const bgMode = layer.bgMode || "solid";

    if (bgMode === "solid" || bgMode === "frosted") {
      const padX = Math.round(fontSize * 0.55);
      const padY = Math.round(fontSize * 0.32);
      const boxW = maxMeasuredW + padX * 2;
      const boxH = totalH + padY * 2;
      drawRoundedRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, Math.round(fontSize * 0.38));
      if (bgMode === "solid") {
        ctx.fillStyle = color.toLowerCase() === "#ffffff" ? "rgba(9, 9, 11, 0.85)" : color;
      } else {
        ctx.fillStyle = "rgba(24, 24, 27, 0.62)";
      }
      ctx.fill();
      if (bgMode === "frosted") {
        ctx.lineWidth = Math.max(1.5, Math.round(baseUnit * 0.0025));
        ctx.strokeStyle = "rgba(255,255,255,0.22)";
        ctx.stroke();
      }
    }

    const startY = -totalH / 2 + lineH / 2;
    lines.forEach((line, idx) => {
      const ly = startY + idx * lineH;
      if (bgMode === "solid") {
        ctx.fillStyle = color.toLowerCase() === "#ffffff" ? "#ffffff" : (color.toLowerCase() === "#111111" ? "#ffffff" : "#09090b");
        ctx.fillText(line, 0, ly);
      } else if (bgMode === "outline") {
        ctx.lineJoin = "round";
        ctx.lineWidth = Math.max(4, Math.round(fontSize * 0.16));
        ctx.strokeStyle = "rgba(0,0,0,0.9)";
        ctx.strokeText(line, 0, ly);
        ctx.fillStyle = color;
        ctx.fillText(line, 0, ly);
      } else {
        ctx.shadowColor = layer.font === "neon" ? color : "rgba(0,0,0,0.72)";
        ctx.shadowBlur = layer.font === "neon" ? Math.round(fontSize * 0.45) : Math.round(fontSize * 0.2);
        ctx.shadowOffsetY = layer.font === "neon" ? 0 : Math.round(fontSize * 0.06);
        ctx.fillStyle = color;
        ctx.fillText(line, 0, ly);
      }
    });

    ctx.restore();
  }

  // 3. Optional Static Caption Baking (used for baked photos or snapshot captures)
  if (Array.isArray(captions) && captions.length > 0 && currentTime !== null) {
    const activeCue = captions.find(
      (c) => String(c?.text || "").trim() && (currentTime === -1 || (currentTime >= Number(c.start || 0) && currentTime <= Number(c.end || 999)))
    );
    if (activeCue) {
      ctx.save();
      const fontSize = Math.round(baseUnit * 0.044);
      ctx.font = `800 ${fontSize}px 'Inter', system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const lines = wrapCanvasText(ctx, activeCue.text, width * 0.82).slice(0, 3);
      const lineH = Math.round(fontSize * 1.25);
      const maxW = Math.max(...lines.map((l) => ctx.measureText(l).width), fontSize);
      const totalH = lines.length * lineH;
      const cy = captionPosition === "top" ? height * 0.16 : captionPosition === "center" ? height * 0.5 : height * 0.82;

      if (captionStyle === "classic" || captionStyle === "pop") {
        const padX = Math.round(fontSize * 0.6);
        const padY = Math.round(fontSize * 0.32);
        drawRoundedRect(ctx, width / 2 - maxW / 2 - padX, cy - totalH / 2 - padY, maxW + padX * 2, totalH + padY * 2, Math.round(fontSize * 0.34));
        ctx.fillStyle = captionStyle === "pop" ? "rgba(250, 204, 21, 0.96)" : "rgba(0, 0, 0, 0.72)";
        ctx.fill();
      }

      const startY = cy - totalH / 2 + lineH / 2;
      lines.forEach((line, idx) => {
        const ly = startY + idx * lineH;
        if (captionStyle === "pop") {
          ctx.fillStyle = "#111111";
          ctx.fillText(line, width / 2, ly);
        } else if (captionStyle === "cinema") {
          ctx.lineWidth = Math.max(3, Math.round(fontSize * 0.14));
          ctx.strokeStyle = "rgba(0,0,0,0.9)";
          ctx.strokeText(line, width / 2, ly);
          ctx.fillStyle = "#fef08a";
          ctx.fillText(line, width / 2, ly);
        } else if (captionStyle === "minimal") {
          ctx.shadowColor = "rgba(0,0,0,0.85)";
          ctx.shadowBlur = Math.round(fontSize * 0.25);
          ctx.fillStyle = "#ffffff";
          ctx.fillText(line, width / 2, ly);
        } else {
          ctx.fillStyle = "#ffffff";
          ctx.fillText(line, width / 2, ly);
        }
      });
      ctx.restore();
    }
  }
}

/**
 * Renders all static Text Layers & Stickers to a transparent PNG Blob
 * so FFmpeg composites exact WYSIWYG typography, badges, and emojis!
 */
export async function renderOverlaysToPngBlob({
  width = 1080,
  height = 1920,
  textLayers = [],
  stickers = []
}) {
  const safeW = Math.max(360, Math.min(1920, Math.round(width / 2) * 2));
  const safeH = Math.max(360, Math.min(1920, Math.round(height / 2) * 2));
  const canvas = document.createElement("canvas");
  canvas.width = safeW;
  canvas.height = safeH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.clearRect(0, 0, safeW, safeH);
  drawOverlaysOnContext(ctx, safeW, safeH, { textLayers, stickers });

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob || null), "image/png");
  });
}

function computeTargetDimensions(srcW, srcH, { rotate = 0, aspect = "original", maxWidth = 1080, maxHeight = 1920 } = {}) {
  const rot = ((Number(rotate || 0) % 360) + 360) % 360;
  const effW = rot === 90 || rot === 270 ? srcH : srcW;
  const effH = rot === 90 || rot === 270 ? srcW : srcH;

  let cropW = effW;
  let cropH = effH;
  const aspectMeta = ASPECT_OPTIONS.find((a) => a.id === aspect);
  if (aspectMeta?.ratio) {
    const ar = aspectMeta.ratio;
    if (effW / effH > ar) {
      cropW = effH * ar;
      cropH = effH;
    } else {
      cropW = effW;
      cropH = effW / ar;
    }
  }

  const scale = Math.min(1, maxWidth / cropW, maxHeight / cropH);
  const outW = Math.max(2, Math.round((cropW * scale) / 2) * 2);
  const outH = Math.max(2, Math.round((cropH * scale) / 2) * 2);
  return { effW, effH, cropW, cropH, outW, outH };
}

function drawTransformedMediaToCanvas(canvas, mediaEl, srcW, srcH, studioState, { maxWidth = 1080, maxHeight = 1920, includeCaptionsAt = null } = {}) {
  const rotate = ((Number(studioState?.rotate || 0) % 360) + 360) % 360;
  const flipH = Boolean(studioState?.flipH);
  const aspect = studioState?.aspect || "original";

  const { effW, effH, cropW, cropH, outW, outH } = computeTargetDimensions(srcW, srcH, {
    rotate,
    aspect,
    maxWidth,
    maxHeight
  });

  // First draw rotated/flipped full frame into a temp canvas
  const rotCanvas = document.createElement("canvas");
  rotCanvas.width = Math.max(2, Math.round(effW));
  rotCanvas.height = Math.max(2, Math.round(effH));
  const rctx = rotCanvas.getContext("2d");
  rctx.save();
  rctx.translate(rotCanvas.width / 2, rotCanvas.height / 2);
  if (flipH) rctx.scale(-1, 1);
  if (rotate) rctx.rotate((rotate * Math.PI) / 180);
  rctx.drawImage(mediaEl, -srcW / 2, -srcH / 2, srcW, srcH);
  rctx.restore();

  // Crop & apply filter + vignette into final output canvas
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  const cssFilter = buildCssFilterString(studioState?.filterPreset, studioState?.adjustments);
  ctx.save();
  if (cssFilter && cssFilter !== "none") {
    ctx.filter = cssFilter;
  }
  const sx = (rotCanvas.width - cropW) / 2;
  const sy = (rotCanvas.height - cropH) / 2;
  ctx.drawImage(rotCanvas, sx, sy, cropW, cropH, 0, 0, outW, outH);
  ctx.restore();

  // Vignette pass
  const vig = getEffectiveVignette(studioState?.filterPreset, studioState?.adjustments);
  if (vig > 0.02) {
    const grad = ctx.createRadialGradient(
      outW / 2,
      outH / 2,
      Math.min(outW, outH) * 0.25,
      outW / 2,
      outH / 2,
      Math.max(outW, outH) * 0.72
    );
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(1, `rgba(0,0,0,${Math.min(0.85, vig).toFixed(2)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, outW, outH);
  }

  // Overlays (text layers, stickers, and optional static caption)
  drawOverlaysOnContext(ctx, outW, outH, {
    textLayers: studioState?.textLayers || [],
    stickers: studioState?.stickers || [],
    captions: includeCaptionsAt !== null ? (studioState?.captions || []) : [],
    captionStyle: studioState?.captionStyle || "classic",
    captionPosition: studioState?.captionPosition || "bottom",
    currentTime: includeCaptionsAt
  });

  return { width: outW, height: outH };
}

/**
 * Bakes all edits on a Photo File (crop, rotate/flip, filters, vignette, text, stickers, captions)
 * into a crisp JPEG File ready for upload or Save-to-Device.
 */
export async function bakeEditedPhotoToFile({
  imageFile,
  studioState,
  maxWidth = 1080,
  maxHeight = 1920,
  quality = 0.92,
  includeCaptions = true
}) {
  const objectUrl = URL.createObjectURL(imageFile);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode image for editing."));
      el.src = objectUrl;
    });

    const canvas = document.createElement("canvas");
    drawTransformedMediaToCanvas(canvas, img, img.naturalWidth || img.width, img.naturalHeight || img.height, studioState, {
      maxWidth,
      maxHeight,
      includeCaptionsAt: includeCaptions ? -1 : null
    });

    const blob = await new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/jpeg", quality));
    if (!blob) throw new Error("Failed encoding edited photo.");
    const baseName = (imageFile.name || "story").replace(/\.[^.]+$/, "");
    return new File([blob], `${baseName}_edited.jpg`, { type: "image/jpeg", lastModified: Date.now() });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Captures the current video frame with all active filters, transforms, overlays, and captions baked in.
 */
export async function captureEditedVideoFrameBlob({
  videoEl,
  studioState,
  maxWidth = 720,
  maxHeight = 1280,
  quality = 0.88
}) {
  if (!videoEl || !videoEl.videoWidth || !videoEl.videoHeight) return null;
  const canvas = document.createElement("canvas");
  drawTransformedMediaToCanvas(canvas, videoEl, videoEl.videoWidth, videoEl.videoHeight, studioState, {
    maxWidth,
    maxHeight,
    includeCaptionsAt: Number(videoEl.currentTime || 0)
  });
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b || null), "image/jpeg", quality));
}

/**
 * Computes the natural output dimensions for overlay PNG rendering matching a media element.
 */
export function getOverlayDimensionsForMedia({ naturalWidth = 1080, naturalHeight = 1920, studioState }) {
  const { outW, outH } = computeTargetDimensions(naturalWidth, naturalHeight, {
    rotate: studioState?.rotate || 0,
    aspect: studioState?.aspect || "original",
    maxWidth: 1080,
    maxHeight: 1920
  });
  return { width: outW, height: outH };
}

/**
 * Triggers a clean browser file download (Save to Device).
 */
export function triggerBlobDownload(blobOrFile, filename = "media_edited.jpg") {
  const url = URL.createObjectURL(blobOrFile);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.className = "no-pop";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
