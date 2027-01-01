// 100% Client-Side Offline Pro Hardsub Video Renderer
// Features Captiono-grade visual styles:
// - Viral Active-Word Solid Pill, Dynamic Neon Yellow Pop, Spotlight Fade, Typewriter w/ Blinking Cursor
// - Real Frosted Glassmorphism (Glass Frost / Indigo / Dark), Neon Aura, Gradient Pill, Metallic Gold Label, Spiral Notebook Paper
// - Top Pinned Hook Title Label, Fast WebCodecs Real MP4 (H.264 + AAC), Trim Start/End, 9:16 Blurred Reels BG, Watermark

import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import {
  type AspectRatioMode,
  type CanvasFitMode,
  SPEAKER_COLORS,
  STYLE_PRESETS,
  type SubtitleCue,
  type SubtitleStyleConfig,
  type TopLabelStyle,
  type TranscriptWord,
  VIDEO_COLOR_FILTERS,
} from '../types';
import { processAudioWithDenoiseAndSfx } from '../utils/audioFx';
import {
  computeUnifiedCutPlan,
  mapOutputTimeToSource,
  remapCuesForJumpCut,
  spliceAudioForJumpCut,
} from '../utils/jumpCut';

export type HardsubBitrate = 'compact' | 'standard' | 'high';
export type HardsubEngineMode = 'auto-mp4' | 'compat';

export interface HardsubRenderOptions {
  style: SubtitleStyleConfig;
  aspectRatio: AspectRatioMode;
  canvasFitMode?: CanvasFitMode;
  bitrate: HardsubBitrate;
  engineMode?: HardsubEngineMode;
  trimStartSec?: number;
  trimEndSec?: number;
  bgMusicBlob?: Blob | null;
  bgMusicVolume?: number;
  bgMusicDucking?: boolean;
  voiceVolume?: number;
  ttsDubBuffer?: AudioBuffer | null;
  ttsDubVolume?: number;
  jumpCutEnabled?: boolean;
  jumpCutThresholdSec?: number;
  exportSpeed?: number;
  isAudioOnly?: boolean;
  audiogramTitle?: string;
  onProgress?: (ratio: number, currentSec: number, totalSec: number, engineLabel?: string) => void;
  signal?: AbortSignal;
}

/**
 * Builds combined CSS / Canvas 2D filter string from Color Preset + Brightness/Contrast/Saturation sliders.
 */
export function buildVideoFilterCss(style: SubtitleStyleConfig): string {
  const parts: string[] = [];
  const preset = VIDEO_COLOR_FILTERS.find((f) => f.id === (style.colorFilter || 'none'));
  if (preset && preset.css) parts.push(preset.css);
  const br = style.filterBrightness ?? 1;
  const ct = style.filterContrast ?? 1;
  const sat = style.filterSaturation ?? 1;
  if (Math.abs(br - 1) > 0.01) parts.push(`brightness(${br.toFixed(2)})`);
  if (Math.abs(ct - 1) > 0.01) parts.push(`contrast(${ct.toFixed(2)})`);
  if (Math.abs(sat - 1) > 0.01) parts.push(`saturate(${sat.toFixed(2)})`);
  return parts.length ? parts.join(' ') : 'none';
}

/**
 * Draws an animated Branded Outro CTA End-Card (e.g. "فالو و سیو یادت نره! ❤️" + PNG Logo + @Channel).
 */
export function drawOutroCardFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  localT: number,
  totalDur: number,
  style: SubtitleStyleConfig
) {
  const p = Math.max(0, Math.min(1, localT / Math.max(0.2, totalDur)));
  const fadeIn = Math.min(1, localT / 0.35);
  const fadeOut = Math.min(1, Math.max(0, (totalDur - localT) / 0.35));
  const alpha = fadeIn * fadeOut;
  const popScale = 0.88 + 0.12 * (1 - Math.pow(1 - Math.min(1, localT / 0.45), 3));

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#090d1a');
  grad.addColorStop(0.5, '#171c36');
  grad.addColorStop(1, '#0c1020');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const glow = ctx.createRadialGradient(w / 2, h * 0.46, 12, w / 2, h * 0.46, Math.min(w, h) * 0.55);
  glow.addColorStop(0, hexToRgba(style.highlightColor || '#7c3aed', 0.34 * alpha));
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(w / 2, h / 2);
  ctx.scale(popScale, popScale);
  ctx.translate(-w / 2, -h / 2);

  const base = Math.min(w, h);
  const fontStack = `"${style.fontFamily || 'Vazirmatn'}", Vazirmatn, sans-serif`;
  let cursorY = h * 0.44;

  // Optional PNG Logo
  if (style.logoDataUrl) {
    const logo = getCachedOverlayImage(style.logoDataUrl);
    if (logo) {
      const maxSz = Math.round(base * 0.22);
      const asp = logo.naturalWidth / Math.max(1, logo.naturalHeight);
      const lw = asp >= 1 ? maxSz : Math.round(maxSz * asp);
      const lh = asp >= 1 ? Math.round(maxSz / asp) : maxSz;
      ctx.drawImage(logo, (w - lw) / 2, cursorY - lh - 22, lw, lh);
      cursorY += 26;
    }
  }

  // Headline CTA
  const titleText = (style.outroTitle || 'فالو و سیو یادت نره! ❤️').trim();
  const tSize = Math.max(26, Math.round(base * 0.068));
  ctx.font = `900 ${tSize}px ${fontStack}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = 16;
  const lines = wrapLines(ctx, titleText, w * 0.82);
  const lineH = Math.round(tSize * 1.32);
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], w / 2, cursorY + i * lineH);
  }
  cursorY += lines.length * lineH + 18;

  // Subtitle / Handle Pill
  const subText = (style.outroSubtitle || style.watermarkText || '').trim();
  if (subText) {
    const sSize = Math.max(18, Math.round(base * 0.042));
    ctx.font = `800 ${sSize}px ${fontStack}`;
    const pillW = Math.min(w * 0.82, ctx.measureText(subText).width + sSize * 2.2);
    const pillH = Math.round(sSize * 1.85);
    ctx.shadowBlur = 0;
    ctx.fillStyle = style.highlightColor || '#7c3aed';
    drawRoundedRect(ctx, (w - pillW) / 2, cursorY - pillH / 2, pillW, pillH, pillH / 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(subText, w / 2, cursorY);
  }

  // Subtle bottom progress wipe
  ctx.fillStyle = hexToRgba(style.highlightColor || '#facc15', 0.85);
  ctx.fillRect(0, h - 6, Math.round(w * p), 6);
  ctx.restore();
}

const overlayImageCache = new Map<string, HTMLImageElement>();

export function getCachedOverlayImage(dataUrl: string): HTMLImageElement | null {
  if (!dataUrl) return null;
  const cached = overlayImageCache.get(dataUrl);
  if (cached) return cached.complete && cached.naturalWidth > 0 ? cached : null;
  const img = new Image();
  img.src = dataUrl;
  overlayImageCache.set(dataUrl, img);
  return null;
}

export function preloadOverlayImage(dataUrl?: string): Promise<HTMLImageElement | null> {
  if (!dataUrl) return Promise.resolve(null);
  const existing = overlayImageCache.get(dataUrl);
  if (existing && existing.complete && existing.naturalWidth > 0) return Promise.resolve(existing);
  return new Promise((resolve) => {
    const img = existing || new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    if (!existing) {
      img.src = dataUrl;
      overlayImageCache.set(dataUrl, img);
    }
  });
}

/**
 * Computes smooth cubic punch-in zoom scale (1.0 .. autoZoomIntensity) for dynamic Reels pacing.
 * Zooms in smoothly during the opening Hook seconds, on cues with an emphasized keyword (`highlightWord`),
 * or on every 3rd cue so viewers stay visually engaged!
 */
export function computeDynamicZoomScale(
  currentTime: number,
  cues: SubtitleCue[],
  style: SubtitleStyleConfig
): number {
  if (!style.autoZoomEnabled) return 1;
  const maxScale = Math.max(1.03, Math.min(1.18, style.autoZoomIntensity || 1.09));
  const idx = cues.findIndex((c) => !c.hidden && currentTime >= c.start - 0.05 && currentTime <= c.end + 0.08);
  if (idx < 0) return 1;
  const cue = cues[idx];

  const isHook = style.hookEndSec && style.hookEndSec > 0 ? currentTime < style.hookEndSec : idx === 0;
  const shouldZoom = isHook || Boolean(cue.highlightWord?.trim()) || idx % 3 === 1;
  if (!shouldZoom) return 1;

  const span = Math.max(0.25, cue.end - cue.start);
  const localT = Math.max(0, Math.min(span, currentTime - cue.start));
  const ramp = Math.min(0.28, span * 0.25);
  let env = 1;
  if (localT < ramp) {
    const p = localT / ramp;
    env = 1 - Math.pow(1 - p, 3);
  } else if (localT > span - ramp) {
    const p = (span - localT) / ramp;
    env = 1 - Math.pow(1 - p, 3);
  }
  return 1 + (maxScale - 1) * Math.max(0, Math.min(1, env));
}

interface TimedWord {
  text: string;
  start: number;
  end: number;
}

export function isWebCodecsMp4Supported(): boolean {
  return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.padEnd(6, '0');
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

function pickRecorderMime(): { mimeType: string; ext: string } {
  const candidates = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' },
    { mimeType: 'video/mp4', ext: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9,opus', ext: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', ext: 'webm' },
    { mimeType: 'video/webm', ext: 'webm' },
  ];
  for (const c of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(c.mimeType)) {
      return c;
    }
  }
  return { mimeType: '', ext: 'webm' };
}

function drawRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const rawLines = text.split('\n');
  const out: string[] = [];
  for (const raw of rawLines) {
    const words = raw.trim().split(/\s+/).filter(Boolean);
    if (!words.length) continue;
    let cur = words[0];
    for (let i = 1; i < words.length; i++) {
      const cand = `${cur} ${words[i]}`;
      if (ctx.measureText(cand).width <= maxWidth) {
        cur = cand;
      } else {
        out.push(cur);
        cur = words[i];
      }
    }
    out.push(cur);
  }
  return out;
}

function isRtlText(text: string): boolean {
  return /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(text);
}

function getTimedWordsForCue(cue: SubtitleCue): TimedWord[] {
  const textWords = cue.text.replace(/\n+/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (!textWords.length) return [];

  if (cue.words && cue.words.length > 0) {
    const cleanRaw = cue.words.filter((w: TranscriptWord) => w.text && w.text !== '\n' && w.text !== '\n\n');
    if (cleanRaw.length === textWords.length) {
      return cleanRaw.map((w, i) => ({
        text: textWords[i],
        start: w.start,
        end: w.end > w.start ? w.end : w.start + 0.35,
      }));
    }
  }

  const duration = Math.max(0.25, cue.end - cue.start);
  const weights = textWords.map((w) => Math.max(2, w.length + 1));
  const totalW = weights.reduce((a, b) => a + b, 0);
  let cursor = cue.start;
  return textWords.map((word, idx) => {
    const sliceDur = (weights[idx] / totalW) * duration;
    const start = cursor;
    const end = idx === textWords.length - 1 ? cue.end : cursor + sliceDur;
    cursor = end;
    return { text: word, start, end };
  });
}

function computeAnimTransform(
  elapsedSec: number,
  animation: SubtitleStyleConfig['animation']
): { alpha: number; scale: number; offsetY: number } {
  if (!animation || animation === 'none') return { alpha: 1, scale: 1, offsetY: 0 };
  const t = Math.max(0, Math.min(1, elapsedSec / 0.16));
  const easeOut = 1 - Math.pow(1 - t, 3);
  if (animation === 'fade') return { alpha: easeOut, scale: 1, offsetY: 0 };
  if (animation === 'pop') {
    const scale = t < 0.7 ? 0.86 + (t / 0.7) * 0.18 : 1.04 - ((t - 0.7) / 0.3) * 0.04;
    return { alpha: Math.min(1, t * 1.6), scale, offsetY: 0 };
  }
  return { alpha: easeOut, scale: 1, offsetY: Math.round((1 - easeOut) * 18) };
}

/**
 * Draws special Captiono container surfaces: Frosted Glass, Indigo Glass, Dark Glass,
 * Diagonal Gradient Pill, Brushed Gold Label, or Vector Spiral Notebook Paper!
 */
function drawStyledContainer(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  boxW: number,
  boxH: number,
  radius: number,
  style: SubtitleStyleConfig,
  canvasW: number,
  canvasH: number,
  bgCanvas?: HTMLCanvasElement | null
) {
  const preset = style.preset;

  // 1) Frosted Glassmorphism (Glass Frost / Indigo / Dark)
  if (preset === 'glass-frost' || preset === 'glass-indigo' || preset === 'glass-dark') {
    ctx.save();
    drawRoundedRect(ctx, x, y, boxW, boxH, radius);
    ctx.clip();

    // Real backdrop blur if underlying video canvas is provided (during Hardsub export!)
    if (bgCanvas) {
      ctx.save();
      ctx.filter = 'blur(14px) saturate(1.25)';
      ctx.drawImage(bgCanvas, 0, 0, canvasW, canvasH);
      ctx.restore();
    }

    // Frosted glass tint fill
    const fillCol =
      preset === 'glass-indigo'
        ? hexToRgba(style.boxColor || '#1e3a8a', Math.max(0.42, style.boxOpacity))
        : preset === 'glass-dark'
          ? hexToRgba(style.boxColor || '#0f172a', Math.max(0.55, style.boxOpacity))
          : `rgba(255, 255, 255, ${Math.max(0.18, Math.min(0.45, style.boxOpacity))})`;
    ctx.fillStyle = fillCol;
    ctx.fillRect(x, y, boxW, boxH);

    // Subtle top specular glass reflection sheen
    const sheen = ctx.createLinearGradient(x, y, x, y + boxH * 0.55);
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.28)');
    sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(x, y, boxW, boxH * 0.55);
    ctx.restore();

    // Crisp luminous glass border + outer glow
    ctx.save();
    drawRoundedRect(ctx, x, y, boxW, boxH, radius);
    ctx.lineWidth = Math.max(1.5, Math.round(boxH * 0.025));
    if (preset === 'glass-indigo') {
      ctx.strokeStyle = style.highlightColor || '#60a5fa';
      ctx.shadowColor = style.highlightColor || '#60a5fa';
      ctx.shadowBlur = 12;
    } else if (preset === 'glass-dark') {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
      ctx.shadowBlur = 10;
    } else {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
      ctx.shadowBlur = 12;
    }
    ctx.stroke();
    ctx.restore();
    return;
  }

  // 2) Vibrant Gradient Pill
  if (preset === 'gradient-pill') {
    ctx.save();
    const grad = ctx.createLinearGradient(x, y, x + boxW, y + boxH);
    grad.addColorStop(0, style.highlightColor || '#ec4899');
    grad.addColorStop(0.52, '#8b5cf6');
    grad.addColorStop(1, style.boxColor || '#3b82f6');
    ctx.shadowColor = 'rgba(139, 92, 246, 0.45)';
    ctx.shadowBlur = 16;
    ctx.fillStyle = grad;
    drawRoundedRect(ctx, x, y, boxW, boxH, radius);
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.stroke();
    ctx.restore();
    return;
  }

  // 3) Metallic Gold Label
  if (preset === 'gold-label') {
    ctx.save();
    ctx.shadowColor = 'rgba(245, 158, 11, 0.45)';
    ctx.shadowBlur = 16;
    ctx.fillStyle = hexToRgba(style.boxColor || '#0c0a09', style.boxOpacity);
    drawRoundedRect(ctx, x, y, boxW, boxH, radius);
    ctx.fill();

    const goldGrad = ctx.createLinearGradient(x, y, x + boxW, y + boxH);
    goldGrad.addColorStop(0, '#fef08a');
    goldGrad.addColorStop(0.45, '#f59e0b');
    goldGrad.addColorStop(0.75, '#fde047');
    goldGrad.addColorStop(1, '#b45309');
    ctx.lineWidth = Math.max(2.5, Math.round(boxH * 0.04));
    ctx.strokeStyle = goldGrad;
    ctx.stroke();
    ctx.restore();
    return;
  }

  // 4) Spiral Notebook Paper Card (vector reproduction of Captiono's notebook shape!)
  if (preset === 'notebook-paper') {
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = hexToRgba(style.boxColor || '#ffffff', Math.max(0.92, style.boxOpacity));
    drawRoundedRect(ctx, x, y, boxW, boxH, Math.min(12, radius));
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#1e293b';
    ctx.stroke();

    // Subtle ruled horizontal line
    ctx.strokeStyle = 'rgba(59, 130, 246, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + 10, y + boxH - 10);
    ctx.lineTo(x + boxW - 10, y + boxH - 10);
    ctx.stroke();

    // Spiral metal rings across the top edge
    const ringStep = Math.max(22, Math.round(boxH * 0.36));
    const ringCount = Math.max(3, Math.floor((boxW - 24) / ringStep));
    const startRx = x + (boxW - (ringCount - 1) * ringStep) / 2;
    const holeR = Math.max(2.5, Math.round(boxH * 0.048));
    const loopR = Math.max(6, Math.round(boxH * 0.12));

    for (let i = 0; i < ringCount; i++) {
      const rx = startRx + i * ringStep;
      // Punch hole dot
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(rx, y + holeR * 2.4, holeR, 0, Math.PI * 2);
      ctx.fill();
      // Wire loop arc
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = Math.max(1.8, holeR * 0.65);
      ctx.beginPath();
      ctx.arc(rx, y + holeR * 0.6, loopR, Math.PI * 0.9, Math.PI * 2.15);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  // 5) WhatsApp Notification Card (Capzy-inspired crisp vector iOS notification pill)
  if (preset === 'whatsapp-notif') {
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
    ctx.shadowBlur = 20;
    ctx.shadowOffsetY = 6;
    ctx.fillStyle = hexToRgba(style.boxColor || '#f3f4f6', Math.max(0.92, style.boxOpacity));
    drawRoundedRect(ctx, x, y, boxW, boxH, Math.min(28, radius));
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.stroke();

    // Avatar circle + green badge on the left
    const avR = Math.max(12, Math.min(22, Math.round(boxH * 0.22)));
    const avX = x + avR + 14;
    const avY = y + boxH * 0.5;
    ctx.fillStyle = '#e5e7eb';
    ctx.beginPath();
    ctx.arc(avX, avY, avR, 0, Math.PI * 2);
    ctx.fill();
    // Person silhouette head & shoulders
    ctx.fillStyle = '#9ca3af';
    ctx.beginPath();
    ctx.arc(avX, avY - avR * 0.2, avR * 0.34, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(avX, avY + avR * 0.62, avR * 0.54, Math.PI * 1.12, Math.PI * 1.88);
    ctx.fill();
    // Green WhatsApp corner badge
    const badgeR = Math.max(5, Math.round(avR * 0.42));
    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.arc(avX + avR * 0.68, avY + avR * 0.62, badgeR, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    // Header row: sender title + timestamp
    const hdrSize = Math.max(11, Math.round(boxH * 0.145));
    ctx.font = `700 ${hdrSize}px Vazirmatn, system-ui, sans-serif`;
    ctx.textBaseline = 'top';
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#111827';
    ctx.fillText(style.notifSender?.trim() || 'WhatsApp', avX + avR + 12, y + 10);
    ctx.font = `500 ${Math.max(10, Math.round(hdrSize * 0.88))}px Vazirmatn, system-ui, sans-serif`;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#6b7280';
    ctx.fillText('now', x + boxW - 16, y + 11);
    ctx.restore();
    return;
  }

  // 6) iPhone Notes Card (Capzy-inspired golden Apple Notes header)
  if (preset === 'iphone-notes') {
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 5;
    ctx.fillStyle = hexToRgba(style.boxColor || '#ffffff', Math.max(0.94, style.boxOpacity));
    drawRoundedRect(ctx, x, y, boxW, boxH, Math.min(20, radius));
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    // Golden iOS Notes top toolbar
    const hdrH = Math.max(24, Math.round(boxH * 0.26));
    const hdrFont = Math.max(11, Math.round(hdrH * 0.48));
    ctx.font = `700 ${hdrFont}px system-ui, -apple-system, sans-serif`;
    ctx.fillStyle = style.highlightColor || '#ca8a04';
    ctx.textBaseline = 'middle';
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.fillText('‹ Notes', x + 14, y + hdrH * 0.54);
    ctx.textAlign = 'right';
    ctx.fillText('Done', x + boxW - 14, y + hdrH * 0.54);

    // Subtle divider line
    ctx.strokeStyle = 'rgba(202, 138, 4, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + 12, y + hdrH);
    ctx.lineTo(x + boxW - 12, y + hdrH);
    ctx.stroke();
    ctx.restore();
    return;
  }

  // 7) Sticky Tape Paper Note (warm cream card + angled tape + folded corner)
  if (preset === 'sticky-tape') {
    ctx.save();
    const fold = Math.max(14, Math.round(Math.min(boxW, boxH) * 0.16));
    ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = hexToRgba(style.boxColor || '#faf6f0', Math.max(0.95, style.boxOpacity));
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + boxW, y);
    ctx.lineTo(x + boxW, y + boxH - fold);
    ctx.lineTo(x + boxW - fold, y + boxH);
    ctx.lineTo(x, y + boxH);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = '#18181b';
    ctx.stroke();

    // Folded corner flap
    ctx.fillStyle = style.highlightColor || '#b95858';
    ctx.beginPath();
    ctx.moveTo(x + boxW - fold, y + boxH);
    ctx.lineTo(x + boxW - fold, y + boxH - fold);
    ctx.lineTo(x + boxW, y + boxH - fold);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Angled masking tape strip at top center
    const tapeW = Math.max(48, Math.round(boxW * 0.24));
    const tapeH = Math.max(14, Math.round(boxH * 0.18));
    ctx.save();
    ctx.translate(x + boxW / 2, y);
    ctx.rotate(-0.08);
    ctx.fillStyle = style.highlightColor || '#b95858';
    ctx.fillRect(-tapeW / 2, -tapeH * 0.55, tapeW, tapeH);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#18181b';
    ctx.strokeRect(-tapeW / 2, -tapeH * 0.55, tapeW, tapeH);
    ctx.restore();
    ctx.restore();
    return;
  }

  // 8) Pinned Torn Paper Note (white paper + 2 colorful pushpins + zigzag torn bottom)
  if (preset === 'sticky-pins') {
    ctx.save();
    const zigH = Math.max(8, Math.round(boxH * 0.08));
    const teeth = Math.max(6, Math.floor(boxW / 24));
    const stepW = boxW / teeth;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.26)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = hexToRgba(style.boxColor || '#ffffff', Math.max(0.95, style.boxOpacity));
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + boxW, y);
    ctx.lineTo(x + boxW, y + boxH - zigH);
    for (let i = teeth; i >= 1; i--) {
      ctx.lineTo(x + (i - 0.5) * stepW, y + boxH);
      ctx.lineTo(x + (i - 1) * stepW, y + boxH - zigH);
    }
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = '#111827';
    ctx.stroke();

    // Two pushpins at top-left & top-right
    const pinR = Math.max(7, Math.round(boxH * 0.08));
    const pins = [
      { px: x + Math.max(24, boxW * 0.16), py: y + 2, col: '#fbbf24' },
      { px: x + boxW - Math.max(24, boxW * 0.16), py: y + 2, col: '#f472b6' },
    ];
    for (const p of pins) {
      ctx.fillStyle = '#9ca3af';
      ctx.beginPath();
      ctx.moveTo(p.px, p.py + pinR * 1.4);
      ctx.lineTo(p.px - 3, p.py + 2);
      ctx.lineTo(p.px + 3, p.py + 2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = p.col;
      ctx.beginPath();
      ctx.arc(p.px, p.py - pinR * 0.35, pinR, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#111827';
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  // 9) Yellow Quote Speech Bubble (bold golden bubble + outer accent line + big quotes + tail)
  if (preset === 'quote-bubble-yellow') {
    ctx.save();
    // Subtle outer offset wireframe outline
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, x - 7, y + 6, boxW + 14, boxH - 12, radius);
    ctx.stroke();

    ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 5;
    ctx.fillStyle = hexToRgba(style.boxColor || '#facc15', Math.max(0.95, style.boxOpacity));
    drawRoundedRect(ctx, x, y, boxW, boxH, radius);
    ctx.fill();
    // Speech pointer tail bottom-right
    const tailX = x + boxW * 0.72;
    const tailH = Math.max(14, Math.round(boxH * 0.22));
    ctx.beginPath();
    ctx.moveTo(tailX - 10, y + boxH - 2);
    ctx.lineTo(tailX + 12, y + boxH - 2);
    ctx.lineTo(tailX - 6, y + boxH + tailH);
    ctx.closePath();
    ctx.fill();

    // Big bold quotation marks
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    const qSize = Math.max(26, Math.round(boxH * 0.42));
    ctx.font = `900 ${qSize}px Georgia, serif`;
    ctx.fillStyle = '#0f172a';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillText('“', x + 10, y - qSize * 0.26);
    ctx.textAlign = 'right';
    ctx.fillText('”', x + boxW - 10, y + boxH - qSize * 0.62);
    ctx.restore();
    return;
  }

  // 10) Teal Comic Speech Bubble (energetic teal pill + comic black frame + quotes + tail)
  if (preset === 'quote-bubble-teal') {
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.32)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 5;
    ctx.fillStyle = hexToRgba(style.boxColor || '#0d9488', Math.max(0.95, style.boxOpacity));
    drawRoundedRect(ctx, x, y, boxW, boxH, Math.min(34, radius));
    ctx.fill();
    const tailX = x + boxW * 0.28;
    const tailH = Math.max(15, Math.round(boxH * 0.24));
    ctx.beginPath();
    ctx.moveTo(tailX - 10, y + boxH - 2);
    ctx.lineTo(tailX + 14, y + boxH - 2);
    ctx.lineTo(tailX - 16, y + boxH + tailH);
    ctx.closePath();
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#042f2e';
    drawRoundedRect(ctx, x, y, boxW, boxH, Math.min(34, radius));
    ctx.stroke();

    const qSize = Math.max(26, Math.round(boxH * 0.4));
    ctx.font = `900 ${qSize}px Georgia, serif`;
    ctx.fillStyle = '#042f2e';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillText('“', x + 10, y - qSize * 0.24);
    ctx.textAlign = 'right';
    ctx.fillText('”', x + boxW - 10, y + boxH - qSize * 0.62);
    ctx.restore();
    return;
  }

  // Default solid rounded box
  ctx.fillStyle = hexToRgba(style.boxColor, style.boxOpacity);
  drawRoundedRect(ctx, x, y, boxW, boxH, radius);
  ctx.fill();
}

/**
 * Draws optional Captiono-style Pinned Header Label at the top of the video (e.g. "۳ نکته طلایی...")
 */
function drawTopPinnedLabel(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  text: string,
  labelStyle: TopLabelStyle,
  fontFamily: string,
  bgCanvas?: HTMLCanvasElement | null
) {
  const clean = text.trim();
  if (!clean) return;
  const fSize = Math.max(15, Math.min(44, Math.round(Math.min(w, h) * 0.036)));
  const fontStack = `"${fontFamily}", Vazirmatn, Tahoma, sans-serif`;

  ctx.save();
  ctx.font = `800 ${fSize}px ${fontStack}`;
  const rtl = isRtlText(clean);
  ctx.direction = rtl ? 'rtl' : 'ltr';
  const maxW = w * 0.84;
  const lines = wrapLines(ctx, clean, maxW);
  if (!lines.length) {
    ctx.restore();
    return;
  }

  const lineH = Math.round(fSize * 1.38);
  const padX = Math.round(fSize * 0.72);
  const padY = Math.round(fSize * 0.36);
  const widest = Math.min(maxW, Math.max(...lines.map((l) => ctx.measureText(l).width)));
  const boxW = widest + padX * 2;
  const boxH = lines.length * lineH + padY * 2;
  const boxX = (w - boxW) / 2;
  const boxY = Math.round(h * 0.065);
  const radius = Math.round(fSize * 0.65);

  const mappedPreset =
    labelStyle === 'glass'
      ? 'glass-frost'
      : labelStyle === 'gradient'
        ? 'gradient-pill'
        : labelStyle === 'gold'
          ? 'gold-label'
          : labelStyle === 'neon'
            ? 'glass-indigo'
            : 'box';

  drawStyledContainer(
    ctx,
    boxX,
    boxY,
    boxW,
    boxH,
    radius,
    {
      preset: mappedPreset,
      boxColor: labelStyle === 'dark' ? '#090d18' : '#0f172a',
      boxOpacity: labelStyle === 'glass' ? 0.24 : 0.82,
      highlightColor: labelStyle === 'neon' ? '#4ade80' : '#ec4899',
    } as SubtitleStyleConfig,
    w,
    h,
    bgCanvas
  );

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = labelStyle === 'gold' ? '#fef3c7' : '#ffffff';
  if (labelStyle === 'neon') {
    ctx.shadowColor = '#4ade80';
    ctx.shadowBlur = 12;
  } else {
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 4;
  }
  lines.forEach((ln, idx) => {
    ctx.fillText(ln, w / 2, boxY + padY + lineH * (idx + 0.5));
  });
  ctx.restore();
}

interface RenderLine {
  text: string;
  isSecondary: boolean;
  dimmed?: boolean;
  rtl: boolean;
  fontSize: number;
  lineHeight: number;
  color: string;
}

export function drawSubtitleOnCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  cue: SubtitleCue | null,
  currentTime: number,
  style: SubtitleStyleConfig,
  nextCue?: SubtitleCue | null,
  bgCanvas?: HTMLCanvasElement | null,
  progressRatio?: number
) {
  // 0a) Blur / Cover Mask over old burned-in subtitles (drawn BEFORE new subtitles!)
  if (style.blurMaskEnabled) {
    const maskH = Math.max(24, Math.round(h * ((style.blurMaskHeightPct || 14) / 100)));
    const maskBottom = Math.round(h * ((style.blurMaskYPct ?? 10) / 100));
    const maskY = Math.max(0, Math.min(h - maskH, h - maskBottom - maskH));
    const mode = style.blurMaskMode || 'blur';
    const strength = Math.max(4, Math.min(32, style.blurMaskStrength || 16));

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, maskY, w, maskH);
    ctx.clip();
    if (bgCanvas && mode !== 'solid') {
      ctx.filter = `blur(${strength}px)`;
      ctx.drawImage(bgCanvas, 0, 0, w, h);
      ctx.filter = 'none';
      ctx.fillStyle = mode === 'dark-blur' ? 'rgba(6, 10, 20, 0.56)' : 'rgba(10, 14, 24, 0.24)';
      ctx.fillRect(0, maskY, w, maskH);
    } else {
      ctx.fillStyle = mode === 'solid' ? 'rgba(4, 7, 15, 0.94)' : 'rgba(10, 14, 24, 0.72)';
      ctx.fillRect(0, maskY, w, maskH);
    }
    ctx.restore();
  }

  // 0) Video Progress Bar Overlay (top or bottom edge)
  if (style.progressBarEnabled && typeof progressRatio === 'number' && Number.isFinite(progressRatio)) {
    const barH = Math.max(3, Math.round((style.progressBarHeightPx || 7) * (Math.min(w, h) / 720)));
    const barY = (style.progressBarPosition || 'bottom') === 'top' ? 0 : h - barH;
    const clamped = Math.max(0, Math.min(1, progressRatio));
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.fillRect(0, barY, w, barH);
    ctx.fillStyle = style.progressBarColor || style.highlightColor || '#facc15';
    ctx.shadowColor = style.progressBarColor || '#facc15';
    ctx.shadowBlur = 8;
    ctx.fillRect(0, barY, Math.round(w * clamped), barH);
    ctx.restore();
  }

  // 0b) PNG Brand Logo Watermark
  if (style.logoDataUrl) {
    const logoImg = getCachedOverlayImage(style.logoDataUrl);
    if (logoImg) {
      ctx.save();
      const baseDim = Math.min(w, h);
      const targetMax = Math.max(28, Math.round(baseDim * ((style.logoSizePct || 12) / 100)));
      const aspect = logoImg.naturalWidth / Math.max(1, logoImg.naturalHeight);
      const drawW = aspect >= 1 ? targetMax : Math.round(targetMax * aspect);
      const drawH = aspect >= 1 ? Math.round(targetMax / aspect) : targetMax;
      const margin = Math.round(baseDim * 0.035);
      const pos = style.logoPosition || 'top-right';
      const lx = pos.endsWith('left') ? margin : w - margin - drawW;
      const ly = pos.startsWith('top') ? margin : h - margin - drawH;
      ctx.globalAlpha = Math.max(0.15, Math.min(1, style.logoOpacity ?? 0.9));
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 8;
      ctx.drawImage(logoImg, lx, ly, drawW, drawH);
      ctx.restore();
    }
  }

  // 0c) Top Pinned Header Label (Captiono-style top glass/gold/gradient title)
  if (style.topLabelText?.trim()) {
    drawTopPinnedLabel(ctx, w, h, style.topLabelText, style.topLabelStyle || 'glass', style.fontFamily, bgCanvas);
  }

  // 1) Optional Watermark
  if (style.watermarkText.trim()) {
    ctx.save();
    const wmSize = Math.max(14, Math.round(Math.min(w, h) * 0.026));
    ctx.font = `700 ${wmSize}px "${style.fontFamily}", Vazirmatn, sans-serif`;
    ctx.fillStyle = `rgba(255, 255, 255, ${style.watermarkOpacity})`;
    ctx.shadowColor = 'rgba(0,0,0,0.75)';
    ctx.shadowBlur = 6;
    ctx.textBaseline = 'middle';
    const margin = Math.round(Math.min(w, h) * 0.035);
    const isLeft = style.watermarkPosition.endsWith('left');
    const isTop = style.watermarkPosition.startsWith('top');
    ctx.textAlign = isLeft ? 'left' : 'right';
    ctx.fillText(
      style.watermarkText.trim(),
      isLeft ? margin : w - margin,
      isTop ? margin + wmSize * 0.5 : h - margin - wmSize * 0.5
    );
    ctx.restore();
  }

  if (!cue || !cue.text.trim() || cue.hidden || cue.cutFromVideo) return;

  // Magic Split: apply separate Hook style preset for the first N seconds if enabled!
  const effectiveStyle: SubtitleStyleConfig =
    style.hookEndSec && style.hookEndSec > 0 && style.hookPreset && currentTime < style.hookEndSec
      ? { ...style, ...STYLE_PRESETS[style.hookPreset].patch }
      : style;

  const preset = effectiveStyle.preset;
  const effectiveTextColor =
    cue.customColor ||
    (cue.speaker && cue.speaker !== '1' ? SPEAKER_COLORS[cue.speaker].color : effectiveStyle.textColor);
  const speakerPrefix = cue.speaker && cue.speaker !== '1' ? '- ' : '';
  const effectiveYPct = cue.customYPos === 'top' ? 80 : cue.customYPos === 'bottom' ? 7 : effectiveStyle.yPositionPct;
  const xCenter = w / 2 + Math.round(w * ((effectiveStyle.xOffsetPct || 0) / 100));
  const rotRad = ((effectiveStyle.rotationDeg || 0) * Math.PI) / 180;
  const alignMode = effectiveStyle.textAlign || 'center';
  const fontItalic = Boolean(effectiveStyle.italic || cue.italic) ? 'italic ' : '';
  const useUnderline = Boolean(effectiveStyle.underline || cue.underline);
  const useStrike = Boolean(effectiveStyle.strikethrough || cue.strikethrough);
  const starWord = (cue.highlightWord || '').trim().toLowerCase();
  const isCreativeFrame =
    preset === 'whatsapp-notif' ||
    preset === 'iphone-notes' ||
    preset === 'sticky-tape' ||
    preset === 'sticky-pins' ||
    preset === 'quote-bubble-yellow' ||
    preset === 'quote-bubble-teal';

  const displayMode = effectiveStyle.displayMode || (effectiveStyle.karaokeHighlight ? 'karaoke' : 'full');
  const baseDim = Math.min(w, h);
  const primarySize = Math.max(15, Math.min(82, Math.round(baseDim * (effectiveStyle.fontSizePct / 100))));
  const secondarySize = Math.max(13, Math.round(primarySize * 0.78));
  const reservedPadX = isCreativeFrame ? Math.round(primarySize * 2.4) : Math.round(primarySize * 1.3);
  const maxWidth = Math.max(
    60,
    Math.min(w * (Math.max(50, Math.min(92, effectiveStyle.maxWidthPct)) / 100), w - reservedPadX - 24)
  );
  const fontStack = `"${effectiveStyle.fontFamily}", Vazirmatn, Tahoma, system-ui, sans-serif`;
  const lineHFactor = Math.max(1.15, Math.min(1.9, effectiveStyle.lineHeightScale || 1.44));
  const baseTextOpacity = Math.max(0.25, Math.min(1, effectiveStyle.textOpacity ?? 1));
  if ('letterSpacing' in ctx) {
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${effectiveStyle.letterSpacingPx || 0}px`;
  }
  // Re-bind style variable to effectiveStyle for all downstream rendering
  style = effectiveStyle;

  const effTime =
    currentTime >= cue.start - 0.05 && currentTime <= cue.end + 0.08
      ? currentTime
      : cue.start + (cue.end - cue.start) * 0.45;

  const timedWords = getTimedWordsForCue(cue);

  let activePrimaryText = `${speakerPrefix}${cue.text}`;
  let segmentStartTime = cue.start;
  let activeWordsSubset: TimedWord[] | null = null;

  if (displayMode === 'chunks' && timedWords.length > 0) {
    const chunkSize = Math.max(2, Math.min(5, style.chunkWordCount || 3));
    const chunks: TimedWord[][] = [];
    for (let i = 0; i < timedWords.length; i += chunkSize) {
      chunks.push(timedWords.slice(i, i + chunkSize));
    }
    const chosen =
      chunks.find((ch) => effTime >= ch[0].start - 0.04 && effTime <= ch[ch.length - 1].end + 0.06) ||
      chunks.find((ch) => effTime < ch[0].start) ||
      chunks[chunks.length - 1];
    activePrimaryText = chosen.map((x) => x.text).join(' ');
    segmentStartTime = chosen[0].start;
    activeWordsSubset = chosen;
  } else if (displayMode === 'word-by-word' && timedWords.length > 0) {
    const chosen =
      timedWords.find((wd) => effTime >= wd.start - 0.04 && wd.end + 0.06 >= effTime) ||
      timedWords.find((wd) => effTime < wd.start) ||
      timedWords[timedWords.length - 1];
    activePrimaryText = chosen.text;
    segmentStartTime = chosen.start;
    activeWordsSubset = [chosen];
  } else if (displayMode === 'progressive' && timedWords.length > 0) {
    const visible = timedWords.filter((wd) => wd.start <= effTime + 0.04);
    const list = visible.length > 0 ? visible : [timedWords[0]];
    activePrimaryText = `${speakerPrefix}${list.map((x) => x.text).join(' ')}`;
    segmentStartTime = list[list.length - 1].start;
    activeWordsSubset = list;
  }

  const anim = computeAnimTransform(Math.max(0, effTime - segmentStartTime), style.animation);

  ctx.save();
  ctx.globalAlpha = anim.alpha * baseTextOpacity;

  const bottomMargin = Math.round(h * (effectiveYPct / 100));

  const isCaptionoDynamicPreset =
    preset === 'viral-pill' ||
    preset === 'viral-yellow-pop' ||
    preset === 'dynamic-spotlight' ||
    preset === 'viral-duo';

  const useWordHighlight =
    (displayMode === 'karaoke' ||
      (style.karaokeHighlight && displayMode === 'chunks') ||
      isCaptionoDynamicPreset ||
      Boolean(starWord)) &&
    displayMode !== 'word-by-word' &&
    displayMode !== 'progressive' &&
    displayMode !== 'scroll-lines' &&
    timedWords.length > 0 &&
    timedWords.length <= 36;

  if (useWordHighlight) {
    const wordsToRender = activeWordsSubset || timedWords;
    ctx.font = `${fontItalic}${style.fontWeight} ${primarySize}px ${fontStack}`;
    ctx.textBaseline = 'middle';
    const rtl = isRtlText(activePrimaryText);
    const lineHeight = Math.round(primarySize * lineHFactor);
    const spaceW = ctx.measureText(' ').width * 1.15;

    const wordLines: Array<Array<{ text: string; start: number; end: number; width: number }>> = [];
    let curLine: Array<{ text: string; start: number; end: number; width: number }> = [];
    let curW = 0;

    for (const wd of wordsToRender) {
      const wWidth = ctx.measureText(wd.text).width;
      if (curLine.length > 0 && curW + spaceW + wWidth > maxWidth) {
        wordLines.push(curLine);
        curLine = [{ text: wd.text, start: wd.start, end: wd.end, width: wWidth }];
        curW = wWidth;
      } else {
        curW += (curLine.length > 0 ? spaceW : 0) + wWidth;
        curLine.push({ text: wd.text, start: wd.start, end: wd.end, width: wWidth });
      }
    }
    if (curLine.length) wordLines.push(curLine);

    const secondaryLines = cue.secondaryText
      ? (() => {
          ctx.font = `${fontItalic}500 ${secondarySize}px ${fontStack}`;
          return wrapLines(ctx, cue.secondaryText, maxWidth);
        })()
      : [];

    ctx.font = `${fontItalic}${style.fontWeight} ${primarySize}px ${fontStack}`;
    const secLineH = Math.round(secondarySize * 1.38);
    const padX = Math.round(primarySize * (preset === 'whatsapp-notif' ? 1.5 : 0.65));
    const padTop =
      preset === 'iphone-notes' || preset === 'whatsapp-notif'
        ? Math.round(primarySize * 1.15)
        : Math.round(primarySize * 0.36);
    const padBot = Math.round(primarySize * 0.38);
    const blockH = wordLines.length * lineHeight + secondaryLines.length * secLineH + padTop + padBot;
    const startY = Math.max(12, Math.min(h - blockH - 12, h - blockH - bottomMargin)) + anim.offsetY;

    if (anim.scale !== 1 || rotRad !== 0) {
      const cy = startY + blockH / 2;
      ctx.translate(xCenter, cy);
      if (rotRad !== 0) ctx.rotate(rotRad);
      if (anim.scale !== 1) ctx.scale(anim.scale, anim.scale);
      ctx.translate(-xCenter, -cy);
    }

    const widestPrimary = Math.max(
      0,
      ...wordLines.map((ln) => ln.reduce((acc, x) => acc + x.width, 0) + Math.max(0, ln.length - 1) * spaceW)
    );
    ctx.font = `${fontItalic}500 ${secondarySize}px ${fontStack}`;
    const widestSec = Math.max(0, ...secondaryLines.map((s) => ctx.measureText(s).width));
    ctx.font = `${fontItalic}${style.fontWeight} ${primarySize}px ${fontStack}`;
    const boxW = Math.min(w - 16, Math.max(widestPrimary, widestSec, isCreativeFrame ? primarySize * 8 : 0) + padX * 2);
    const boxLeft = Math.max(8, Math.min(w - boxW - 8, xCenter - boxW / 2));

    if (style.boxEnabled || isCreativeFrame) {
      drawStyledContainer(ctx, boxLeft, startY, boxW, blockH, style.boxRadius, style, w, h, bgCanvas);
    }

    // Floating Smart Emoji badge above the caption block
    if (cue.emoji) {
      ctx.save();
      const emSize = Math.max(26, Math.round(primarySize * 1.15));
      ctx.font = `${emSize}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 10;
      ctx.fillText(cue.emoji, boxLeft + boxW / 2, Math.max(emSize + 4, startY - 6));
      ctx.restore();
    }

    wordLines.forEach((ln, lineIdx) => {
      const totalLineW = ln.reduce((acc, x) => acc + x.width, 0) + Math.max(0, ln.length - 1) * spaceW;
      const y = startY + padTop + lineHeight * (lineIdx + 0.5);
      const innerLeft = boxLeft + (preset === 'whatsapp-notif' ? padX * 1.35 : padX * 0.6);
      const innerRight = boxLeft + boxW - padX * 0.6;
      let cursorX: number;
      if (alignMode === 'left') {
        cursorX = rtl ? innerLeft + totalLineW : innerLeft;
      } else if (alignMode === 'right') {
        cursorX = rtl ? innerRight : innerRight - totalLineW;
      } else {
        const cxLine = boxLeft + boxW / 2;
        cursorX = rtl ? cxLine + totalLineW / 2 : cxLine - totalLineW / 2;
      }
      ctx.textAlign = rtl ? 'right' : 'left';
      ctx.direction = rtl ? 'rtl' : 'ltr';

      for (const wd of ln) {
        const isStarred = Boolean(starWord) && wd.text.toLowerCase().includes(starWord);
        const isTimedHighlight = displayMode === 'karaoke' || style.karaokeHighlight || isCaptionoDynamicPreset;
        const isActive = isTimedHighlight && effTime >= wd.start - 0.04 && effTime <= wd.end + 0.06;
        const isSpoken = isTimedHighlight && effTime >= wd.start - 0.04;
        ctx.save();

        // 1) Captiono's signature #1 style: solid vibrant purple/colored pill behind active word!
        if (preset === 'viral-pill' && isActive) {
          const pillPadX = Math.round(primarySize * 0.28);
          const pillH = Math.round(primarySize * 1.24);
          const px = rtl ? cursorX - wd.width - pillPadX : cursorX - pillPadX;
          ctx.shadowColor = hexToRgba(style.highlightColor, 0.55);
          ctx.shadowBlur = 14;
          ctx.fillStyle = style.highlightColor;
          drawRoundedRect(ctx, px, y - pillH / 2, wd.width + pillPadX * 2, pillH, Math.round(primarySize * 0.28));
          ctx.fill();
          ctx.shadowBlur = 0;
        } else if (isActive && !style.boxEnabled && preset === 'karaoke') {
          const pillPadX = Math.round(primarySize * 0.22);
          const pillH = Math.round(primarySize * 1.18);
          const px = rtl ? cursorX - wd.width - pillPadX : cursorX - pillPadX;
          ctx.fillStyle = hexToRgba(style.highlightColor, 0.24);
          drawRoundedRect(ctx, px, y - pillH / 2, wd.width + pillPadX * 2, pillH, Math.round(primarySize * 0.22));
          ctx.fill();
        }

        // 2) Captiono Dynamic Neon Yellow / Spotlight progressive illumination + Starred Keyword boost
        let wordColor = effectiveTextColor;
        let wordAlpha = anim.alpha * baseTextOpacity;

        if (isStarred) {
          wordColor = style.highlightColor || '#facc15';
          ctx.shadowColor = hexToRgba(wordColor, 0.65);
          ctx.shadowBlur = 14;
        } else if (preset === 'viral-yellow-pop') {
          if (isSpoken) {
            wordColor = style.highlightColor;
            ctx.shadowColor = style.highlightColor;
            ctx.shadowBlur = isActive ? 22 : 12;
          } else {
            wordAlpha = anim.alpha * baseTextOpacity * 0.42;
            ctx.shadowColor = 'rgba(0,0,0,0.85)';
            ctx.shadowBlur = 10;
          }
        } else if (preset === 'dynamic-spotlight') {
          if (isActive) {
            wordColor = style.highlightColor;
            ctx.shadowColor = 'rgba(255,255,255,0.65)';
            ctx.shadowBlur = 16;
          } else if (isSpoken) {
            wordAlpha = anim.alpha * baseTextOpacity * 0.88;
            ctx.shadowColor = 'rgba(0,0,0,0.85)';
            ctx.shadowBlur = 10;
          } else {
            wordAlpha = anim.alpha * baseTextOpacity * 0.36;
          }
        } else if (preset === 'viral-pill') {
          wordColor = effectiveTextColor;
          ctx.shadowColor = 'rgba(0,0,0,0.85)';
          ctx.shadowBlur = isActive ? 4 : style.shadowBlur;
        } else {
          wordColor = isActive ? style.highlightColor : effectiveTextColor;
          if (style.shadowBlur > 0) {
            ctx.shadowColor = 'rgba(0,0,0,0.88)';
            ctx.shadowBlur = style.shadowBlur;
          }
        }

        ctx.globalAlpha = wordAlpha;

        // Pop zoom on active dynamic word or starred keyword
        if (isStarred || (isActive && (preset === 'viral-yellow-pop' || preset === 'dynamic-spotlight'))) {
          const cx = rtl ? cursorX - wd.width / 2 : cursorX + wd.width / 2;
          ctx.translate(cx, y);
          ctx.scale(isStarred ? 1.12 : 1.07, isStarred ? 1.12 : 1.07);
          ctx.translate(-cx, -y);
        }

        if (style.outlineWidth > 0 && !(preset === 'viral-pill' && isActive)) {
          ctx.lineJoin = 'round';
          ctx.lineWidth = Math.max(2, Math.round(style.outlineWidth * (primarySize / 34)));
          ctx.strokeStyle = style.outlineColor;
          ctx.strokeText(wd.text, cursorX, y);
        }
        ctx.fillStyle = wordColor;
        ctx.fillText(wd.text, cursorX, y);

        // Optional underline / strikethrough per word
        if (useUnderline || useStrike) {
          const lx1 = rtl ? cursorX - wd.width : cursorX;
          const lx2 = rtl ? cursorX : cursorX + wd.width;
          ctx.strokeStyle = wordColor;
          ctx.lineWidth = Math.max(2, Math.round(primarySize * 0.065));
          if (useUnderline) {
            ctx.beginPath();
            ctx.moveTo(lx1, y + primarySize * 0.48);
            ctx.lineTo(lx2, y + primarySize * 0.48);
            ctx.stroke();
          }
          if (useStrike) {
            ctx.beginPath();
            ctx.moveTo(lx1, y);
            ctx.lineTo(lx2, y);
            ctx.stroke();
          }
        }
        ctx.restore();
        cursorX += rtl ? -(wd.width + spaceW) : wd.width + spaceW;
      }
    });

    if (secondaryLines.length) {
      ctx.font = `${fontItalic}500 ${secondarySize}px ${fontStack}`;
      ctx.textAlign = 'center';
      ctx.direction = isRtlText(cue.secondaryText || '') ? 'rtl' : 'ltr';
      const secStartY = startY + padTop + wordLines.length * lineHeight;
      secondaryLines.forEach((ln, idx) => {
        const y = secStartY + secLineH * (idx + 0.5);
        ctx.fillStyle = style.secondaryColor;
        if (style.outlineWidth > 0) {
          ctx.lineWidth = Math.max(2, Math.round(style.outlineWidth * 0.7));
          ctx.strokeStyle = style.outlineColor;
          ctx.strokeText(ln, boxLeft + boxW / 2, y);
        }
        ctx.fillText(ln, boxLeft + boxW / 2, y);
      });
    }

    ctx.restore();
    return;
  }

  // Standard, Glass, Neon Aura, Gradient, Gold, Notebook, Typewriter, Chunks, Word-by-Word, Scroll-Lines
  const blocks: Array<{ text: string; isSecondary: boolean; dimmed?: boolean }> = [];
  if (displayMode === 'scroll-lines') {
    blocks.push({ text: activePrimaryText, isSecondary: false });
    if (nextCue && nextCue.text.trim()) {
      blocks.push({ text: nextCue.text.trim(), isSecondary: true, dimmed: true });
    }
  } else if (cue.secondaryText && style.bilingualOrder === 'original-top') {
    blocks.push({ text: cue.secondaryText, isSecondary: true });
    blocks.push({ text: activePrimaryText, isSecondary: false });
  } else {
    blocks.push({ text: activePrimaryText, isSecondary: false });
    if (cue.secondaryText) blocks.push({ text: cue.secondaryText, isSecondary: true });
  }

  const effPrimarySize = displayMode === 'word-by-word' ? Math.min(88, Math.round(primarySize * 1.2)) : primarySize;

  const renderLines: RenderLine[] = [];
  for (const blk of blocks) {
    const fSize = blk.isSecondary ? secondarySize : effPrimarySize;
    const fWeight = blk.isSecondary ? 500 : style.fontWeight;
    ctx.font = `${fontItalic}${fWeight} ${fSize}px ${fontStack}`;
    const wrapped = wrapLines(ctx, blk.text, maxWidth);
    const rtl = isRtlText(blk.text);
    for (const ln of wrapped) {
      renderLines.push({
        text: ln,
        isSecondary: blk.isSecondary,
        dimmed: blk.dimmed,
        rtl,
        fontSize: fSize,
        lineHeight: Math.round(fSize * lineHFactor),
        color: blk.dimmed ? 'rgba(226, 232, 240, 0.58)' : blk.isSecondary ? style.secondaryColor : effectiveTextColor,
      });
    }
  }

  if (!renderLines.length) {
    ctx.restore();
    return;
  }

  const padX =
    preset === 'whatsapp-notif'
      ? Math.round(effPrimarySize * 1.45)
      : preset === 'quote-bubble-yellow' || preset === 'quote-bubble-teal'
        ? Math.round(effPrimarySize * 1.1)
        : Math.round(effPrimarySize * 0.72);
  const padTop =
    preset === 'iphone-notes'
      ? Math.round(effPrimarySize * 1.25)
      : preset === 'whatsapp-notif'
        ? Math.round(effPrimarySize * 1.1)
        : preset === 'notebook-paper' || preset === 'sticky-tape' || preset === 'sticky-pins'
          ? Math.round(effPrimarySize * 0.62)
          : Math.round(effPrimarySize * 0.38);
  const padBot =
    preset === 'sticky-pins' || preset === 'sticky-tape'
      ? Math.round(effPrimarySize * 0.62)
      : Math.round(effPrimarySize * 0.4);
  const totalLinesH = renderLines.reduce((acc, l) => acc + l.lineHeight, 0);
  const blockH = totalLinesH + padTop + padBot;
  const startY = Math.max(12, Math.min(h - blockH - 12, h - blockH - bottomMargin)) + anim.offsetY;

  if (anim.scale !== 1 || rotRad !== 0) {
    const cy = startY + blockH / 2;
    ctx.translate(xCenter, cy);
    if (rotRad !== 0) ctx.rotate(rotRad);
    if (anim.scale !== 1) ctx.scale(anim.scale, anim.scale);
    ctx.translate(-xCenter, -cy);
  }

  let widest = 0;
  for (const l of renderLines) {
    ctx.font = `${fontItalic}${l.isSecondary ? 500 : style.fontWeight} ${l.fontSize}px ${fontStack}`;
    widest = Math.max(widest, ctx.measureText(l.text).width);
  }

  const hasContainer =
    style.boxEnabled ||
    isCreativeFrame ||
    preset === 'glass-frost' ||
    preset === 'glass-indigo' ||
    preset === 'glass-dark' ||
    preset === 'gradient-pill' ||
    preset === 'gold-label' ||
    preset === 'notebook-paper';

  const minFrameW = isCreativeFrame ? Math.min(w - 32, Math.round(effPrimarySize * 9.5)) : 0;
  const boxW = Math.min(w - 16, Math.max(widest + padX * 2, minFrameW));
  const boxLeft = Math.max(8, Math.min(w - boxW - 8, xCenter - boxW / 2));

  if (hasContainer && preset !== 'reels') {
    drawStyledContainer(ctx, boxLeft, startY, boxW, blockH, style.boxRadius, style, w, h, bgCanvas);
  }

  // Floating Smart Emoji badge above the caption block
  if (cue.emoji) {
    ctx.save();
    const emSize = Math.max(26, Math.round(effPrimarySize * 1.15));
    ctx.font = `${emSize}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 10;
    ctx.fillText(cue.emoji, boxLeft + boxW / 2, Math.max(emSize + 4, startY - 6));
    ctx.restore();
  }

  let curY = startY + padTop + (preset === 'notebook-paper' ? Math.round(effPrimarySize * 0.12) : 0);
  ctx.textBaseline = 'middle';

  const innerTextLeft = boxLeft + (preset === 'whatsapp-notif' ? Math.max(58, padX * 1.25) : padX * 0.7);
  const innerTextRight = boxLeft + boxW - padX * 0.7;
  const innerTextCenter =
    preset === 'whatsapp-notif' ? (innerTextLeft + innerTextRight) / 2 : boxLeft + boxW / 2;
  const drawX = alignMode === 'left' ? innerTextLeft : alignMode === 'right' ? innerTextRight : innerTextCenter;
  ctx.textAlign = alignMode;

  for (let i = 0; i < renderLines.length; i++) {
    const l = renderLines[i];
    const yCenter = curY + l.lineHeight / 2;
    ctx.font = `${fontItalic}${l.isSecondary ? 500 : style.fontWeight} ${l.fontSize}px ${fontStack}`;
    ctx.direction = l.rtl ? 'rtl' : 'ltr';
    const tw = ctx.measureText(l.text).width;

    if (style.boxEnabled && preset === 'reels' && !l.dimmed) {
      const pillW = Math.min(w - 16, tw + padX * 1.4);
      const pillH = l.lineHeight * 0.92;
      ctx.fillStyle = hexToRgba(l.isSecondary ? '#0f172a' : style.boxColor, style.boxOpacity);
      drawRoundedRect(ctx, innerTextCenter - pillW / 2, yCenter - pillH / 2, pillW, pillH, style.boxRadius);
      ctx.fill();
    }

    ctx.save();
    if (preset === 'neon-aura' && !l.dimmed) {
      ctx.shadowColor = style.highlightColor || '#4ade80';
      ctx.shadowBlur = 26;
      ctx.fillStyle = style.highlightColor || '#4ade80';
      ctx.fillText(l.text, drawX, yCenter);
      ctx.shadowBlur = 12;
      ctx.fillStyle = l.color;
      ctx.fillText(l.text, drawX, yCenter);
    } else {
      if (style.outlineWidth > 0 && !l.dimmed) {
        ctx.lineJoin = 'round';
        ctx.lineWidth = Math.max(2, Math.round(style.outlineWidth * (l.fontSize / 36)));
        ctx.strokeStyle = style.outlineColor;
      }
      if (style.shadowBlur > 0) {
        ctx.shadowColor = 'rgba(0, 0, 0, 0.88)';
        ctx.shadowBlur = style.shadowBlur;
      }
      ctx.fillStyle = l.color;
      if (style.outlineWidth > 0 && !l.dimmed) {
        ctx.strokeText(l.text, drawX, yCenter);
      }
      ctx.fillText(l.text, drawX, yCenter);
    }

    // Optional Underline / Strikethrough decoration
    if (!l.isSecondary && (useUnderline || useStrike)) {
      const lx1 = alignMode === 'center' ? drawX - tw / 2 : alignMode === 'left' ? drawX : drawX - tw;
      const lx2 = lx1 + tw;
      ctx.strokeStyle = l.color;
      ctx.lineWidth = Math.max(2, Math.round(l.fontSize * 0.065));
      ctx.shadowBlur = 0;
      if (useUnderline) {
        ctx.beginPath();
        ctx.moveTo(lx1, yCenter + l.fontSize * 0.48);
        ctx.lineTo(lx2, yCenter + l.fontSize * 0.48);
        ctx.stroke();
      }
      if (useStrike) {
        ctx.beginPath();
        ctx.moveTo(lx1, yCenter);
        ctx.lineTo(lx2, yCenter);
        ctx.stroke();
      }
    }

    // Blinking typewriter caret on the last primary line
    if (preset === 'typewriter-cursor' && !l.isSecondary && i === renderLines.length - 1) {
      const blinkOn = Math.floor(effTime * 3.2) % 2 === 0;
      if (blinkOn) {
        const caretX = l.rtl ? drawX - tw / 2 - 6 : drawX + tw / 2 + 6;
        const caretH = Math.round(l.fontSize * 1.1);
        ctx.shadowColor = style.highlightColor || '#f43f5e';
        ctx.shadowBlur = 8;
        ctx.fillStyle = style.highlightColor || '#f43f5e';
        ctx.fillRect(caretX - 2, yCenter - caretH / 2, 4, caretH);
      }
    }
    ctx.restore();

    curY += l.lineHeight;
  }

  ctx.restore();
}

/**
 * Renders any single subtitle cue onto a crisp transparent-background PNG sticker
 * (ideal for Instagram Stories, Canva, InShot & CapCut!).
 */
export async function renderCueToTransparentPng(
  cue: SubtitleCue,
  style: SubtitleStyleConfig
): Promise<Blob> {
  if (document.fonts?.ready) {
    await document.fonts.ready.catch(() => {});
  }
  const w = 1080;
  const h = 640;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');

  const stickerStyle: SubtitleStyleConfig = {
    ...style,
    animation: 'none',
    yPositionPct: 36,
    xOffsetPct: 0,
    topLabelText: '',
    watermarkText: '',
  };
  const midTime = cue.start + (cue.end - cue.start) * 0.5;
  drawSubtitleOnCanvas(ctx, w, h, { ...cue, hidden: false }, midTime, stickerStyle);

  // Auto-crop transparent margins with 28px breathing room
  const imgData = ctx.getImageData(0, 0, w, h).data;
  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (imgData[(y * w + x) * 4 + 3] > 8) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  let outCanvas = canvas;
  if (maxX > minX && maxY > minY) {
    const pad = 28;
    const cx = Math.max(0, minX - pad);
    const cy = Math.max(0, minY - pad);
    const cw = Math.min(w - cx, maxX - minX + pad * 2);
    const ch = Math.min(h - cy, maxY - minY + pad * 2);
    outCanvas = document.createElement('canvas');
    outCanvas.width = Math.max(2, cw);
    outCanvas.height = Math.max(2, ch);
    outCanvas.getContext('2d')?.drawImage(canvas, cx, cy, cw, ch, 0, 0, cw, ch);
  }

  return await new Promise<Blob>((resolve, reject) => {
    outCanvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('PNG export failed'));
    }, 'image/png');
  });
}

function computeCanvasSize(srcW: number, srcH: number, aspectRatio: AspectRatioMode): { w: number; h: number } {
  if (aspectRatio === '9:16') return { w: 720, h: 1280 };
  if (aspectRatio === '1:1') return { w: 1080, h: 1080 };
  if (aspectRatio === '16:9') return { w: 1280, h: 720 };
  const scale = Math.min(1, 1280 / Math.max(srcW, srcH));
  return {
    w: Math.max(2, Math.round((srcW * scale) / 2) * 2),
    h: Math.max(2, Math.round((srcH * scale) / 2) * 2),
  };
}

function drawVideoFrameFitted(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  canvasW: number,
  canvasH: number,
  aspectRatio: AspectRatioMode,
  fitMode: CanvasFitMode = 'fit-blur',
  zoomScale = 1,
  filterCss = 'none'
) {
  ctx.save();
  if (zoomScale > 1.001) {
    ctx.translate(canvasW / 2, canvasH / 2);
    ctx.scale(zoomScale, zoomScale);
    ctx.translate(-canvasW / 2, -canvasH / 2);
  }
  if (filterCss && filterCss !== 'none') {
    ctx.filter = filterCss;
  }
  if (aspectRatio === 'original') {
    ctx.drawImage(video, 0, 0, canvasW, canvasH);
    ctx.restore();
    return;
  }

  const vw = video.videoWidth || canvasW;
  const vh = video.videoHeight || canvasH;
  const coverScale = Math.max(canvasW / vw, canvasH / vh);
  const bgW = vw * coverScale;
  const bgH = vh * coverScale;

  if (fitMode === 'fill-crop') {
    // Full-bleed center crop (Captiono Fill mode)
    ctx.drawImage(video, (canvasW - bgW) / 2, (canvasH - bgH) / 2, bgW, bgH);
    ctx.restore();
    return;
  }

  // Fit mode with blurred darkened background (Captiono Fit mode)
  ctx.save();
  ctx.filter = 'blur(26px) brightness(0.42)';
  ctx.drawImage(video, (canvasW - bgW) / 2, (canvasH - bgH) / 2, bgW, bgH);
  ctx.restore();

  const containScale = Math.min(canvasW / vw, canvasH / vh);
  const fgW = vw * containScale;
  const fgH = vh * containScale;
  ctx.drawImage(video, (canvasW - fgW) / 2, (canvasH - fgH) / 2, fgW, fgH);
  ctx.restore();
}

async function seekVideoPrecise(video: HTMLVideoElement, timeSec: number): Promise<void> {
  if (Math.abs(video.currentTime - timeSec) < 0.004) return;
  await new Promise<void>((resolve) => {
    const onSeeked = () => {
      video.removeEventListener('seeked', onSeeked);
      resolve();
    };
    video.addEventListener('seeked', onSeeked, { once: true });
    video.currentTime = timeSec;
    setTimeout(() => {
      video.removeEventListener('seeked', onSeeked);
      resolve();
    }, 350);
  });
}

async function burnSubtitlesWebCodecsMp4(
  videoBlob: Blob,
  cues: SubtitleCue[],
  options: HardsubRenderOptions
): Promise<{ blob: Blob; ext: string }> {
  if (!isWebCodecsMp4Supported()) {
    throw new Error('WEBCODECS_UNSUPPORTED');
  }

  const videoUrl = URL.createObjectURL(videoBlob);
  const video = document.createElement('video');
  video.src = videoUrl;
  video.playsInline = true;
  video.muted = true;
  video.crossOrigin = 'anonymous';
  video.preload = 'auto';

  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('ویدیو قابل بارگذاری نیست.'));
    });

    const fullDur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
    const startSec = Math.max(0, Math.min(fullDur - 0.2, options.trimStartSec || 0));
    const endSec =
      options.trimEndSec && options.trimEndSec > startSec + 0.2
        ? Math.min(fullDur, options.trimEndSec)
        : fullDur;
    const clipDur = Math.max(0.2, endSec - startSec);

    const { w: width, h: height } = computeCanvasSize(
      video.videoWidth || 1280,
      video.videoHeight || 720,
      options.aspectRatio
    );

    const fps = 25;
    const videoBitrate = options.bitrate === 'high' ? 7_500_000 : options.bitrate === 'compact' ? 2_000_000 : 4_000_000;

    const avcCandidates = ['avc1.640028', 'avc1.4d002a', 'avc1.42001f'];
    let chosenCodec = '';
    for (const c of avcCandidates) {
      const sup = await VideoEncoder.isConfigSupported({
        codec: c,
        width,
        height,
        bitrate: videoBitrate,
        framerate: fps,
      }).catch(() => ({ supported: false }));
      if (sup.supported) {
        chosenCodec = c;
        break;
      }
    }
    if (!chosenCodec) throw new Error('WEBCODECS_UNSUPPORTED');

    let decodedAudio: AudioBuffer | null = null;
    let audioCfg: {
      muxCodec: 'aac' | 'opus';
      webCodec: string;
      sampleRate: number;
      channels: number;
      bitrate: number;
    } | null = null;

    // 1) Decode source video's audio track (or generate silent base if only bgMusicBlob is provided)
    try {
      const ac = new AudioContext();
      try {
        decodedAudio = await ac.decodeAudioData(await videoBlob.arrayBuffer());
      } finally {
        await ac.close().catch(() => {});
      }
    } catch {
      decodedAudio = null;
    }

    const wantsAudio = Boolean(decodedAudio || options.bgMusicBlob || (options.style.captionSfx && options.style.captionSfx !== 'none'));

    // 2) Probe best supported WebCodecs AudioEncoder config (AAC first for universal MP4, Opus fallback for Chromium/Windows!)
    if (wantsAudio && typeof AudioEncoder !== 'undefined' && typeof AudioData !== 'undefined') {
      const candidates: Array<{
        muxCodec: 'aac' | 'opus';
        webCodec: string;
        sampleRate: number;
        channels: number;
        bitrate: number;
      }> = [
        { muxCodec: 'aac', webCodec: 'mp4a.40.2', sampleRate: 48000, channels: 2, bitrate: 128_000 },
        { muxCodec: 'aac', webCodec: 'mp4a.40.2', sampleRate: 44100, channels: 2, bitrate: 128_000 },
        { muxCodec: 'aac', webCodec: 'mp4a.40.2', sampleRate: 48000, channels: 1, bitrate: 96_000 },
        { muxCodec: 'opus', webCodec: 'opus', sampleRate: 48000, channels: 2, bitrate: 128_000 },
        { muxCodec: 'opus', webCodec: 'opus', sampleRate: 48000, channels: 1, bitrate: 96_000 },
      ];
      for (const cand of candidates) {
        const sup = await AudioEncoder.isConfigSupported({
          codec: cand.webCodec,
          sampleRate: cand.sampleRate,
          numberOfChannels: cand.channels,
          bitrate: cand.bitrate,
        }).catch(() => ({ supported: false }));
        if (sup.supported) {
          audioCfg = cand;
          break;
        }
      }
    }

    // NEVER silently export a muted video if the source had audio and WebCodecs cannot encode audio!
    if (decodedAudio && !audioCfg) {
      throw new Error('WEBCODECS_AUDIO_UNSUPPORTED');
    }

    const audioChannels = audioCfg ? audioCfg.channels : 2;
    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target,
      video: { codec: 'avc', width, height },
      audio: audioCfg
        ? { codec: audioCfg.muxCodec, numberOfChannels: audioCfg.channels, sampleRate: audioCfg.sampleRate }
        : undefined,
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset',
    });

    let encodeErr: Error | null = null;
    const videoEncoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (e) => {
        encodeErr = e instanceof Error ? e : new Error(String(e));
      },
    });
    videoEncoder.configure({ codec: chosenCodec, width, height, bitrate: videoBitrate, framerate: fps });

    let audioEncoder: AudioEncoder | null = null;
    let audioChunkCount = 0;
    if (audioCfg) {
      audioEncoder = new AudioEncoder({
        output: (chunk, meta) => {
          audioChunkCount++;
          muxer.addAudioChunk(chunk, meta);
        },
        error: (e) => {
          encodeErr = e instanceof Error ? e : new Error(String(e));
        },
      });
      audioEncoder.configure({
        codec: audioCfg.webCodec,
        sampleRate: audioCfg.sampleRate,
        numberOfChannels: audioCfg.channels,
        bitrate: audioCfg.bitrate,
      });
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('عدم دسترسی به Canvas 2D');

    // Offscreen background canvas for real frosted glass blur!
    const bgCanvas = document.createElement('canvas');
    bgCanvas.width = width;
    bgCanvas.height = height;
    const bgCtx = bgCanvas.getContext('2d');

    if (document.fonts?.ready) {
      await document.fonts.ready.catch(() => {});
    }
    await preloadOverlayImage(options.style.logoDataUrl);

    // Optional Descript-style Text Cut + Auto Jump-Cut Silence Removal + Export Speed + Animated Outro CTA Card
    const speed = Math.max(0.75, Math.min(1.75, options.exportSpeed || 1));
    const jcPlan = computeUnifiedCutPlan(
      cues,
      startSec,
      endSec,
      Boolean(options.jumpCutEnabled),
      options.jumpCutThresholdSec || 0.65
    );
    const useJumpCut = Boolean(jcPlan && jcPlan.savedSec >= 0.2 && jcPlan.segments.length > 0);
    const baseContentDur = useJumpCut && jcPlan ? jcPlan.outputDurationSec : clipDur;
    const contentOutDur = baseContentDur / speed;
    const outroDur = options.style.outroEnabled ? Math.max(1.5, Math.min(5, options.style.outroDurationSec || 2.5)) : 0;
    const totalOutDuration = contentOutDur + outroDur;
    const renderCues = useJumpCut && jcPlan ? remapCuesForJumpCut(cues, jcPlan) : cues;
    const filterCss = buildVideoFilterCss(options.style);

    const totalFrames = Math.max(1, Math.ceil(totalOutDuration * fps));
    const frameDurationUs = Math.round(1_000_000 / fps);

    for (let i = 0; i < totalFrames; i++) {
      if (options.signal?.aborted) throw new Error('عملیات ساخت ویدیو لغو شد.');
      if (encodeErr) throw encodeErr;

      const outT = Math.min(totalOutDuration, i / fps);
      if (outroDur > 0 && outT >= contentOutDur) {
        drawOutroCardFrame(ctx, width, height, outT - contentOutDur, outroDur, options.style);
      } else {
        const unscaledT = Math.min(baseContentDur, outT * speed);
        const srcT = useJumpCut && jcPlan ? mapOutputTimeToSource(jcPlan, unscaledT) : Math.min(endSec, startSec + unscaledT);
        const cueEvalT = useJumpCut ? unscaledT : srcT;
        await seekVideoPrecise(video, srcT);

        const zoomScale = computeDynamicZoomScale(cueEvalT, renderCues, options.style);
        drawVideoFrameFitted(ctx, video, width, height, options.aspectRatio, options.canvasFitMode, zoomScale, filterCss);
        if (bgCtx) bgCtx.drawImage(canvas, 0, 0);

        const cueIdx = renderCues.findIndex((c) => cueEvalT >= c.start - 0.04 && cueEvalT <= c.end + 0.06);
        const cue = cueIdx >= 0 ? renderCues[cueIdx] : null;
        const nextCue = cueIdx >= 0 && cueIdx + 1 < renderCues.length ? renderCues[cueIdx + 1] : null;
        drawSubtitleOnCanvas(
          ctx,
          width,
          height,
          cue,
          cueEvalT,
          options.style,
          nextCue,
          bgCanvas,
          outT / Math.max(0.1, totalOutDuration)
        );
      }

      const frame = new VideoFrame(canvas, { timestamp: i * frameDurationUs, duration: frameDurationUs });
      videoEncoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
      frame.close();

      if (videoEncoder.encodeQueueSize > 8) {
        await videoEncoder.flush();
      }

      if (i % 4 === 0 || i === totalFrames - 1) {
        options.onProgress?.(
          Math.min(0.92, (i + 1) / totalFrames) * 0.92,
          outT,
          totalOutDuration,
          useJumpCut ? 'WebCodecs MP4 + Jump-Cut' : speed !== 1 ? `WebCodecs MP4 (${speed}×)` : 'WebCodecs MP4'
        );
      }
    }

    await videoEncoder.flush();
    videoEncoder.close();

    if (audioEncoder && audioCfg) {
      // Optionally decode Background Music blob for offline mixing
      let bgMusicBuffer: AudioBuffer | null = null;
      if (options.bgMusicBlob) {
        try {
          const mac = new AudioContext();
          try {
            bgMusicBuffer = await mac.decodeAudioData(await options.bgMusicBlob.arrayBuffer());
          } finally {
            await mac.close().catch(() => {});
          }
        } catch {
          bgMusicBuffer = null;
        }
      }

      // If video had no native audio but user added BG music or SFX, build a silent base AudioBuffer
      let baseAudio = decodedAudio;
      if (!baseAudio) {
        const tmpOff = new OfflineAudioContext(audioCfg.channels, Math.max(1, Math.ceil(endSec * audioCfg.sampleRate)), audioCfg.sampleRate);
        baseAudio = tmpOff.createBuffer(audioCfg.channels, Math.max(1, Math.ceil(endSec * audioCfg.sampleRate)), audioCfg.sampleRate);
      }

      const speechIntervals = cues
        .filter((c) => !c.hidden && !c.cutFromVideo)
        .map((c) => ({ start: c.start, end: c.end }));

      let processedAudio: AudioBuffer;
      if (useJumpCut && jcPlan) {
        // First apply Denoise+SFX+TTS at 1x, splice out cut/silent regions, then apply speed & BG music ducking + outro padding
        const fullProc = await processAudioWithDenoiseAndSfx(baseAudio, {
          denoise: Boolean(options.style.voiceDenoise && decodedAudio),
          sfx: options.style.captionSfx || 'none',
          sfxVolume: options.style.sfxVolume ?? 0.35,
          cueStartTimesSec: speechIntervals.map((c) => c.start),
          trimStartSec: startSec,
          trimEndSec: endSec,
          targetSampleRate: audioCfg.sampleRate,
          targetChannels: audioCfg.channels,
          voiceVolume: options.voiceVolume ?? 1,
          ttsDubBuffer: options.ttsDubBuffer,
          ttsDubVolume: options.ttsDubVolume ?? 1,
        });
        const spliced = spliceAudioForJumpCut(fullProc, jcPlan, startSec);
        const remappedIntervals = renderCues
          .filter((c) => !c.hidden && !c.cutFromVideo)
          .map((c) => ({ start: c.start, end: c.end }));
        processedAudio = await processAudioWithDenoiseAndSfx(spliced, {
          denoise: false,
          sfx: 'none',
          sfxVolume: 0,
          cueStartTimesSec: [],
          trimStartSec: 0,
          trimEndSec: spliced.duration,
          targetSampleRate: audioCfg.sampleRate,
          targetChannels: audioCfg.channels,
          voiceVolume: 1,
          bgMusicBuffer,
          bgMusicVolume: options.bgMusicVolume ?? 0.18,
          bgMusicDucking: options.bgMusicDucking ?? true,
          speechIntervals: remappedIntervals,
          playbackRate: speed,
          appendSilenceSec: outroDur,
        });
      } else {
        processedAudio = await processAudioWithDenoiseAndSfx(baseAudio, {
          denoise: Boolean(options.style.voiceDenoise && decodedAudio),
          sfx: options.style.captionSfx || 'none',
          sfxVolume: options.style.sfxVolume ?? 0.35,
          cueStartTimesSec: speechIntervals.map((c) => c.start),
          trimStartSec: startSec,
          trimEndSec: endSec,
          targetSampleRate: audioCfg.sampleRate,
          targetChannels: audioCfg.channels,
          voiceVolume: options.voiceVolume ?? 1,
          bgMusicBuffer,
          bgMusicVolume: options.bgMusicVolume ?? 0.18,
          bgMusicDucking: options.bgMusicDucking ?? true,
          speechIntervals,
          ttsDubBuffer: options.ttsDubBuffer,
          ttsDubVolume: options.ttsDubVolume ?? 1,
          playbackRate: speed,
          appendSilenceSec: outroDur,
        });
      }

      const sr = processedAudio.sampleRate;
      const chunkSamples = audioCfg.muxCodec === 'opus' ? 960 : 1024;

      for (let pos = 0; pos < processedAudio.length; pos += chunkSamples) {
        if (options.signal?.aborted) throw new Error('عملیات ساخت ویدیو لغو شد.');
        if (encodeErr) throw encodeErr;
        const count = Math.min(chunkSamples, processedAudio.length - pos);
        const planar = new Float32Array(count * audioChannels);
        for (let ch = 0; ch < audioChannels; ch++) {
          const chData = processedAudio.getChannelData(Math.min(ch, processedAudio.numberOfChannels - 1));
          planar.set(chData.subarray(pos, pos + count), ch * count);
        }
        const tsUs = Math.round((pos / sr) * 1_000_000);
        const audioData = new AudioData({
          format: 'f32-planar',
          sampleRate: sr,
          numberOfFrames: count,
          numberOfChannels: audioChannels,
          timestamp: tsUs,
          data: planar,
        });
        audioEncoder.encode(audioData);
        audioData.close();
        if (audioEncoder.encodeQueueSize > 16) {
          await audioEncoder.flush();
        }
      }
      await audioEncoder.flush();
      audioEncoder.close();
      if (encodeErr) throw encodeErr;
      if (decodedAudio && audioChunkCount === 0) {
        throw new Error('WEBCODECS_AUDIO_EMPTY');
      }
    }

    muxer.finalize();
    options.onProgress?.(1, clipDur, clipDur, 'WebCodecs MP4');
    return { blob: new Blob([target.buffer], { type: 'video/mp4' }), ext: 'mp4' };
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(videoUrl);
  }
}

const AUDIOGRAM_THEMES: Record<string, { c1: string; c2: string; c3: string; bar: string; accent: string }> = {
  indigo: { c1: '#0f172a', c2: '#1e1b4b', c3: '#312e81', bar: '#818cf8', accent: '#38bdf8' },
  sunset: { c1: '#1c1917', c2: '#431407', c3: '#7c2d12', bar: '#fb923c', accent: '#facc15' },
  emerald: { c1: '#022c22', c2: '#064e3b', c3: '#065f46', bar: '#34d399', accent: '#a7f3d0' },
  rose: { c1: '#1f0714', c2: '#4c0519', c3: '#881337', bar: '#fb7185', accent: '#f472b6' },
  obsidian: { c1: '#09090b', c2: '#18181b', c3: '#27272a', bar: '#e4e4e7', accent: '#facc15' },
};

export function drawAudiogramFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  levels: number[],
  style: SubtitleStyleConfig,
  title?: string,
  coverImg?: HTMLImageElement | null
) {
  const th = AUDIOGRAM_THEMES[style.audiogramTheme || 'indigo'] || AUDIOGRAM_THEMES.indigo;
  if (coverImg && coverImg.complete && coverImg.naturalWidth > 0) {
    const scale = Math.max(w / coverImg.naturalWidth, h / coverImg.naturalHeight) * (1.02 + Math.sin(t * 0.4) * 0.015);
    const dw = coverImg.naturalWidth * scale;
    const dh = coverImg.naturalHeight * scale;
    ctx.drawImage(coverImg, (w - dw) / 2, (h - dh) / 2, dw, dh);
    ctx.fillStyle = 'rgba(5, 8, 18, 0.56)';
    ctx.fillRect(0, 0, w, h);
  } else {
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, th.c1);
    grad.addColorStop(0.55, th.c2);
    grad.addColorStop(1, th.c3);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle animated glow orb behind visualizer
    const orbX = w * (0.5 + Math.sin(t * 0.6) * 0.08);
    const orbY = h * 0.36;
    const rad = Math.min(w, h) * 0.45;
    const rg = ctx.createRadialGradient(orbX, orbY, 10, orbX, orbY, rad);
    rg.addColorStop(0, hexToRgba(th.accent, 0.28));
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, w, h);
  }

  // Optional podcast title badge near upper area
  if (title?.trim() && !style.topLabelText?.trim()) {
    ctx.save();
    const tSize = Math.max(18, Math.round(Math.min(w, h) * 0.034));
    ctx.font = `800 ${tSize}px "${style.fontFamily}", Vazirmatn, sans-serif`;
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 10;
    const clipped = title.trim().length > 42 ? title.trim().slice(0, 42) + '…' : title.trim();
    ctx.fillText(clipped, w / 2, h * 0.14);
    ctx.restore();
  }

  // Animated symmetric spectrum bars
  const barCount = Math.max(16, levels.length);
  const areaW = Math.min(w * 0.78, 680);
  const startX = (w - areaW) / 2;
  const centerY = h * 0.38;
  const maxBarH = Math.min(h * 0.22, 180);
  const slotW = areaW / barCount;
  const barW = Math.max(4, slotW * 0.58);

  ctx.save();
  const barGrad = ctx.createLinearGradient(0, centerY - maxBarH / 2, 0, centerY + maxBarH / 2);
  barGrad.addColorStop(0, th.accent);
  barGrad.addColorStop(0.5, th.bar);
  barGrad.addColorStop(1, th.accent);
  ctx.fillStyle = barGrad;
  ctx.shadowColor = th.accent;
  ctx.shadowBlur = 14;
  for (let i = 0; i < barCount; i++) {
    const lv = Math.max(0.08, Math.min(1, levels[i] || 0.1));
    const bh = Math.max(barW, Math.round(lv * maxBarH));
    const bx = startX + i * slotW + (slotW - barW) / 2;
    drawRoundedRect(ctx, bx, centerY - bh / 2, barW, bh, barW / 2);
    ctx.fill();
  }
  ctx.restore();
}

export async function renderAudiogramToVideo(
  audioBlob: Blob,
  cues: SubtitleCue[],
  options: HardsubRenderOptions
): Promise<{ blob: Blob; ext: string }> {
  if (!isWebCodecsMp4Supported()) {
    throw new Error('ساخت ویدیو از فایل صوتی (Audiogram) نیازمند پشتیبانی WebCodecs مرورگر است.');
  }

  const ac = new AudioContext();
  let decodedAudio: AudioBuffer;
  try {
    decodedAudio = await ac.decodeAudioData(await audioBlob.arrayBuffer());
  } finally {
    await ac.close().catch(() => {});
  }

  const fullDur = Math.max(0.5, decodedAudio.duration);
  const startSec = Math.max(0, Math.min(fullDur - 0.2, options.trimStartSec || 0));
  const endSec =
    options.trimEndSec && options.trimEndSec > startSec + 0.2
      ? Math.min(fullDur, options.trimEndSec)
      : fullDur;
  const clipDur = Math.max(0.2, endSec - startSec);

  const chosenAspect = options.aspectRatio === 'original' ? '9:16' : options.aspectRatio;
  const { w: width, h: height } = computeCanvasSize(720, 1280, chosenAspect);
  const fps = 25;
  const videoBitrate = options.bitrate === 'high' ? 6_000_000 : options.bitrate === 'compact' ? 1_800_000 : 3_200_000;

  let chosenCodec = '';
  for (const c of ['avc1.640028', 'avc1.4d002a', 'avc1.42001f']) {
    const sup = await VideoEncoder.isConfigSupported({
      codec: c,
      width,
      height,
      bitrate: videoBitrate,
      framerate: fps,
    }).catch(() => ({ supported: false }));
    if (sup.supported) {
      chosenCodec = c;
      break;
    }
  }
  if (!chosenCodec) throw new Error('کدک ویدیو پشتیبانی نمی‌شود.');

  let audioCfg: { muxCodec: 'aac' | 'opus'; webCodec: string; sampleRate: number; channels: number; bitrate: number } | null = null;
  for (const cand of [
    { muxCodec: 'aac' as const, webCodec: 'mp4a.40.2', sampleRate: 48000, channels: 2, bitrate: 128_000 },
    { muxCodec: 'aac' as const, webCodec: 'mp4a.40.2', sampleRate: 44100, channels: 2, bitrate: 128_000 },
    { muxCodec: 'opus' as const, webCodec: 'opus', sampleRate: 48000, channels: 2, bitrate: 128_000 },
  ]) {
    const sup = await AudioEncoder.isConfigSupported({
      codec: cand.webCodec,
      sampleRate: cand.sampleRate,
      numberOfChannels: cand.channels,
      bitrate: cand.bitrate,
    }).catch(() => ({ supported: false }));
    if (sup.supported) {
      audioCfg = cand;
      break;
    }
  }
  if (!audioCfg) throw new Error('کدک صدا برای Audiogram پشتیبانی نمی‌شود.');

  let bgMusicBuffer: AudioBuffer | null = null;
  if (options.bgMusicBlob) {
    try {
      const mac = new AudioContext();
      try {
        bgMusicBuffer = await mac.decodeAudioData(await options.bgMusicBlob.arrayBuffer());
      } finally {
        await mac.close().catch(() => {});
      }
    } catch {
      bgMusicBuffer = null;
    }
  }

  const jcPlan = computeUnifiedCutPlan(
    cues,
    startSec,
    endSec,
    Boolean(options.jumpCutEnabled),
    options.jumpCutThresholdSec || 0.65
  );
  const useJumpCut = Boolean(jcPlan && jcPlan.savedSec >= 0.2 && jcPlan.segments.length > 0);
  const outDuration = useJumpCut && jcPlan ? jcPlan.outputDurationSec : clipDur;
  const renderCues = useJumpCut && jcPlan ? remapCuesForJumpCut(cues, jcPlan) : cues;

  const speechIntervals = cues
    .filter((c) => !c.hidden && !c.cutFromVideo)
    .map((c) => ({ start: c.start, end: c.end }));

  let processedAudio = await processAudioWithDenoiseAndSfx(decodedAudio, {
    denoise: Boolean(options.style.voiceDenoise),
    sfx: options.style.captionSfx || 'none',
    sfxVolume: options.style.sfxVolume ?? 0.35,
    cueStartTimesSec: speechIntervals.map((c) => c.start),
    trimStartSec: startSec,
    trimEndSec: endSec,
    targetSampleRate: audioCfg.sampleRate,
    targetChannels: audioCfg.channels,
    voiceVolume: options.voiceVolume ?? 1,
    bgMusicBuffer,
    bgMusicVolume: options.bgMusicVolume ?? 0.18,
    bgMusicDucking: options.bgMusicDucking ?? true,
    speechIntervals,
    ttsDubBuffer: options.ttsDubBuffer,
    ttsDubVolume: options.ttsDubVolume ?? 1,
  });
  if (useJumpCut && jcPlan) {
    processedAudio = spliceAudioForJumpCut(processedAudio, jcPlan, startSec);
  }

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: 'avc', width, height },
    audio: { codec: audioCfg.muxCodec, numberOfChannels: audioCfg.channels, sampleRate: audioCfg.sampleRate },
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  });

  let encodeErr: Error | null = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => {
      encodeErr = e instanceof Error ? e : new Error(String(e));
    },
  });
  videoEncoder.configure({ codec: chosenCodec, width, height, bitrate: videoBitrate, framerate: fps });

  const audioEncoder = new AudioEncoder({
    output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
    error: (e) => {
      encodeErr = e instanceof Error ? e : new Error(String(e));
    },
  });
  audioEncoder.configure({
    codec: audioCfg.webCodec,
    sampleRate: audioCfg.sampleRate,
    numberOfChannels: audioCfg.channels,
    bitrate: audioCfg.bitrate,
  });

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');

  const bgCanvas = document.createElement('canvas');
  bgCanvas.width = width;
  bgCanvas.height = height;
  const bgCtx = bgCanvas.getContext('2d');

  if (document.fonts?.ready) await document.fonts.ready.catch(() => {});
  const [coverImg] = await Promise.all([
    preloadOverlayImage(options.style.audiogramBgDataUrl),
    preloadOverlayImage(options.style.logoDataUrl),
  ]);

  const pcm = processedAudio.getChannelData(0);
  const sr = processedAudio.sampleRate;
  const barCount = 32;
  const totalFrames = Math.max(1, Math.ceil(outDuration * fps));
  const frameDurationUs = Math.round(1_000_000 / fps);
  const prevLevels = new Array<number>(barCount).fill(0.12);

  for (let i = 0; i < totalFrames; i++) {
    if (options.signal?.aborted) throw new Error('عملیات ساخت ویدیو لغو شد.');
    if (encodeErr) throw encodeErr;

    const outT = Math.min(outDuration, i / fps);
    const cueEvalT = useJumpCut ? outT : startSec + outT;
    const centerSample = Math.floor(outT * sr);
    const winSamples = Math.max(256, Math.floor(sr / fps));

    // Compute symmetric audio-reactive spectrum bars from PCM slice
    const half = barCount / 2;
    const subLen = Math.max(8, Math.floor(winSamples / half));
    for (let b = 0; b < half; b++) {
      let sumSq = 0;
      const s0 = Math.max(0, centerSample + b * subLen);
      const s1 = Math.min(pcm.length, s0 + subLen);
      for (let k = s0; k < s1; k++) {
        const v = pcm[k];
        sumSq += v * v;
      }
      const rms = s1 > s0 ? Math.sqrt(sumSq / (s1 - s0)) : 0;
      const shaped = Math.min(1, 0.1 + Math.pow(rms * 3.4, 0.72) * (0.65 + 0.35 * Math.sin(b * 0.7 + outT * 5)));
      const idxL = half - 1 - b;
      const idxR = half + b;
      prevLevels[idxL] = prevLevels[idxL] * 0.55 + shaped * 0.45;
      prevLevels[idxR] = prevLevels[idxR] * 0.55 + shaped * 0.45;
    }

    drawAudiogramFrame(ctx, width, height, outT, prevLevels, options.style, options.audiogramTitle, coverImg);
    if (bgCtx) bgCtx.drawImage(canvas, 0, 0);

    const cueIdx = renderCues.findIndex((c) => cueEvalT >= c.start - 0.04 && cueEvalT <= c.end + 0.06);
    const cue = cueIdx >= 0 ? renderCues[cueIdx] : null;
    const nextCue = cueIdx >= 0 && cueIdx + 1 < renderCues.length ? renderCues[cueIdx + 1] : null;
    drawSubtitleOnCanvas(
      ctx,
      width,
      height,
      cue,
      cueEvalT,
      options.style,
      nextCue,
      bgCanvas,
      outT / Math.max(0.1, outDuration)
    );

    const frame = new VideoFrame(canvas, { timestamp: i * frameDurationUs, duration: frameDurationUs });
    videoEncoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
    frame.close();
    if (videoEncoder.encodeQueueSize > 8) await videoEncoder.flush();

    if (i % 4 === 0 || i === totalFrames - 1) {
      options.onProgress?.(Math.min(0.92, (i + 1) / totalFrames) * 0.92, outT, outDuration, 'Audiogram MP4');
    }
  }

  await videoEncoder.flush();
  videoEncoder.close();

  const chunkSamples = audioCfg.muxCodec === 'opus' ? 960 : 1024;
  for (let pos = 0; pos < processedAudio.length; pos += chunkSamples) {
    if (options.signal?.aborted) throw new Error('عملیات ساخت ویدیو لغو شد.');
    if (encodeErr) throw encodeErr;
    const count = Math.min(chunkSamples, processedAudio.length - pos);
    const planar = new Float32Array(count * audioCfg.channels);
    for (let ch = 0; ch < audioCfg.channels; ch++) {
      const chData = processedAudio.getChannelData(Math.min(ch, processedAudio.numberOfChannels - 1));
      planar.set(chData.subarray(pos, pos + count), ch * count);
    }
    const audioData = new AudioData({
      format: 'f32-planar',
      sampleRate: sr,
      numberOfFrames: count,
      numberOfChannels: audioCfg.channels,
      timestamp: Math.round((pos / sr) * 1_000_000),
      data: planar,
    });
    audioEncoder.encode(audioData);
    audioData.close();
    if (audioEncoder.encodeQueueSize > 16) await audioEncoder.flush();
  }
  await audioEncoder.flush();
  audioEncoder.close();
  if (encodeErr) throw encodeErr;

  muxer.finalize();
  options.onProgress?.(1, outDuration, outDuration, 'Audiogram MP4');
  return { blob: new Blob([target.buffer], { type: 'video/mp4' }), ext: 'mp4' };
}

export async function burnSubtitlesToVideo(
  videoBlob: Blob,
  cues: SubtitleCue[],
  options: HardsubRenderOptions
): Promise<{ blob: Blob; ext: string }> {
  if (options.isAudioOnly) {
    return await renderAudiogramToVideo(videoBlob, cues, options);
  }
  if ((options.engineMode || 'auto-mp4') === 'auto-mp4' && isWebCodecsMp4Supported()) {
    try {
      return await burnSubtitlesWebCodecsMp4(videoBlob, cues, options);
    } catch (err) {
      if (options.signal?.aborted) throw err;
      console.warn('WebCodecs MP4 fallback to MediaRecorder:', err);
    }
  }

  if (typeof MediaRecorder === 'undefined') {
    throw new Error('مرورگر این دستگاه از ضبط ویدیو پشتیبانی نمی‌کند.');
  }

  const videoUrl = URL.createObjectURL(videoBlob);
  const video = document.createElement('video');
  video.src = videoUrl;
  video.playsInline = true;
  video.muted = false;
  video.volume = 1;
  video.crossOrigin = 'anonymous';
  video.preload = 'auto';
  video.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:2px;height:2px;opacity:0.001;pointer-events:none;';
  document.body.appendChild(video);

  let audioCtx: AudioContext | null = null;
  let rafId = 0;

  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('ویدیو برای چسباندن زیرنویس قابل بارگذاری نیست.'));
    });

    const fullDur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
    const startSec = Math.max(0, Math.min(fullDur - 0.2, options.trimStartSec || 0));
    const endSec =
      options.trimEndSec && options.trimEndSec > startSec + 0.2
        ? Math.min(fullDur, options.trimEndSec)
        : fullDur;
    const clipDur = Math.max(0.2, endSec - startSec);

    const { w: width, h: height } = computeCanvasSize(
      video.videoWidth || 1280,
      video.videoHeight || 720,
      options.aspectRatio
    );

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('عدم دسترسی به Canvas 2D');

    const bgCanvas = document.createElement('canvas');
    bgCanvas.width = width;
    bgCanvas.height = height;
    const bgCtx = bgCanvas.getContext('2d');

    if (document.fonts?.ready) {
      await document.fonts.ready.catch(() => {});
    }

    const canvasStream = canvas.captureStream(30);
    const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

    try {
      audioCtx = new AudioContext();
      const source = audioCtx.createMediaElementSource(video);
      const dest = audioCtx.createMediaStreamDestination();
      source.connect(dest);
      for (const t of dest.stream.getAudioTracks()) {
        tracks.push(t);
      }
      if (audioCtx.state === 'suspended') await audioCtx.resume();
    } catch {
      // Video without audio track
    }

    const bps = options.bitrate === 'high' ? 8_000_000 : options.bitrate === 'compact' ? 2_000_000 : 4_200_000;
    const combinedStream = new MediaStream(tracks);
    const { mimeType, ext } = pickRecorderMime();
    const recorder = new MediaRecorder(
      combinedStream,
      mimeType ? { mimeType, videoBitsPerSecond: bps } : { videoBitsPerSecond: bps }
    );

    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const donePromise = new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType || 'video/webm' }));
      recorder.onerror = (ev: any) => reject(new Error(ev?.error?.message || 'خطا در کدگذاری ویدیو'));
    });

    let finished = false;
    let finishResolve!: () => void;
    const finishWait = new Promise<void>((r) => {
      finishResolve = r;
    });

    const stopNow = () => {
      if (finished) return;
      finished = true;
      video.pause();
      finishResolve();
    };

    options.signal?.addEventListener('abort', stopNow, { once: true });

    const renderLoop = () => {
      if (finished || video.paused || video.ended || options.signal?.aborted) return;
      const t = video.currentTime;
      if (t >= endSec - 0.03) {
        stopNow();
        return;
      }
      drawVideoFrameFitted(ctx, video, width, height, options.aspectRatio, options.canvasFitMode);
      if (bgCtx) bgCtx.drawImage(canvas, 0, 0);
      const cueIdx = cues.findIndex((c) => t >= c.start - 0.04 && t <= c.end + 0.06);
      const cue = cueIdx >= 0 ? cues[cueIdx] : null;
      const nextCue = cueIdx >= 0 && cueIdx + 1 < cues.length ? cues[cueIdx + 1] : null;
      drawSubtitleOnCanvas(ctx, width, height, cue, t, options.style, nextCue, bgCanvas);
      options.onProgress?.(Math.min(0.99, (t - startSec) / clipDur), t - startSec, clipDur, 'MediaRecorder');
      rafId = requestAnimationFrame(renderLoop);
    };

    video.onended = stopNow;
    recorder.start(250);
    video.currentTime = startSec;
    await video.play();
    renderLoop();

    await finishWait;
    cancelAnimationFrame(rafId);

    if (!options.signal?.aborted) {
      drawVideoFrameFitted(ctx, video, width, height, options.aspectRatio, options.canvasFitMode);
      options.onProgress?.(1, clipDur, clipDur, 'MediaRecorder');
    }

    if (recorder.state !== 'inactive') {
      recorder.stop();
    }

    const outBlob = await donePromise;
    if (options.signal?.aborted) {
      throw new Error('عملیات ساخت ویدیو لغو شد.');
    }
    return { blob: outBlob, ext };
  } finally {
    cancelAnimationFrame(rafId);
    video.pause();
    video.removeAttribute('src');
    video.load();
    video.remove();
    URL.revokeObjectURL(videoUrl);
    if (audioCtx) {
      await audioCtx.close().catch(() => {});
    }
  }
}
