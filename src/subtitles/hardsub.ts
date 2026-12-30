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
} from '../types';
import { processAudioWithDenoiseAndSfx } from '../utils/audioFx';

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
  onProgress?: (ratio: number, currentSec: number, totalSec: number, engineLabel?: string) => void;
  signal?: AbortSignal;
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
  bgCanvas?: HTMLCanvasElement | null
) {
  // 0) Top Pinned Header Label (Captiono-style top glass/gold/gradient title)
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

  if (!cue || !cue.text.trim()) return;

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

  const displayMode = effectiveStyle.displayMode || (effectiveStyle.karaokeHighlight ? 'karaoke' : 'full');
  const baseDim = Math.min(w, h);
  const primarySize = Math.max(16, Math.min(82, Math.round(baseDim * (effectiveStyle.fontSizePct / 100))));
  const secondarySize = Math.max(14, Math.round(primarySize * 0.78));
  const maxWidth = w * (Math.max(50, Math.min(96, effectiveStyle.maxWidthPct)) / 100);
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
    (displayMode === 'karaoke' || (style.karaokeHighlight && displayMode === 'chunks') || isCaptionoDynamicPreset) &&
    displayMode !== 'word-by-word' &&
    displayMode !== 'progressive' &&
    displayMode !== 'scroll-lines' &&
    timedWords.length > 0 &&
    timedWords.length <= 36;

  if (useWordHighlight) {
    const wordsToRender = activeWordsSubset || timedWords;
    ctx.font = `${style.fontWeight} ${primarySize}px ${fontStack}`;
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
          ctx.font = `500 ${secondarySize}px ${fontStack}`;
          return wrapLines(ctx, cue.secondaryText, maxWidth);
        })()
      : [];

    ctx.font = `${style.fontWeight} ${primarySize}px ${fontStack}`;
    const secLineH = Math.round(secondarySize * 1.38);
    const padX = Math.round(primarySize * 0.62);
    const padY = Math.round(primarySize * 0.36);
    const blockH = wordLines.length * lineHeight + secondaryLines.length * secLineH + padY * 2;
    const startY = Math.max(12, Math.min(h - blockH - 12, h - blockH - bottomMargin)) + anim.offsetY;

    if (anim.scale !== 1) {
      const cy = startY + blockH / 2;
      ctx.translate(w / 2, cy);
      ctx.scale(anim.scale, anim.scale);
      ctx.translate(-w / 2, -cy);
    }

    if (style.boxEnabled) {
      const widestPrimary = Math.max(
        0,
        ...wordLines.map((ln) => ln.reduce((acc, x) => acc + x.width, 0) + Math.max(0, ln.length - 1) * spaceW)
      );
      ctx.font = `500 ${secondarySize}px ${fontStack}`;
      const widestSec = Math.max(0, ...secondaryLines.map((s) => ctx.measureText(s).width));
      ctx.font = `${style.fontWeight} ${primarySize}px ${fontStack}`;
      const boxW = Math.min(w - 16, Math.max(widestPrimary, widestSec) + padX * 2);
      drawStyledContainer(ctx, (w - boxW) / 2, startY, boxW, blockH, style.boxRadius, style, w, h, bgCanvas);
    }

    wordLines.forEach((ln, lineIdx) => {
      const totalLineW = ln.reduce((acc, x) => acc + x.width, 0) + Math.max(0, ln.length - 1) * spaceW;
      const y = startY + padY + lineHeight * (lineIdx + 0.5);
      let cursorX = rtl ? (w + totalLineW) / 2 : (w - totalLineW) / 2;
      ctx.textAlign = rtl ? 'right' : 'left';
      ctx.direction = rtl ? 'rtl' : 'ltr';

      for (const wd of ln) {
        const isActive = effTime >= wd.start - 0.04 && effTime <= wd.end + 0.06;
        const isSpoken = effTime >= wd.start - 0.04;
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

        // 2) Captiono Dynamic Neon Yellow / Spotlight progressive illumination
        let wordColor = effectiveTextColor;
        let wordAlpha = anim.alpha;

        if (preset === 'viral-yellow-pop') {
          if (isSpoken) {
            wordColor = style.highlightColor; // Luminous yellow
            ctx.shadowColor = style.highlightColor;
            ctx.shadowBlur = isActive ? 22 : 12;
          } else {
            wordAlpha = anim.alpha * 0.42;
            ctx.shadowColor = 'rgba(0,0,0,0.85)';
            ctx.shadowBlur = 10;
          }
        } else if (preset === 'dynamic-spotlight') {
          if (isActive) {
            wordColor = style.highlightColor;
            ctx.shadowColor = 'rgba(255,255,255,0.65)';
            ctx.shadowBlur = 16;
          } else if (isSpoken) {
            wordAlpha = anim.alpha * 0.88;
            ctx.shadowColor = 'rgba(0,0,0,0.85)';
            ctx.shadowBlur = 10;
          } else {
            wordAlpha = anim.alpha * 0.36;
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

        // Subtle pop zoom on active word for dynamic presets
        if (isActive && (preset === 'viral-yellow-pop' || preset === 'dynamic-spotlight')) {
          const cx = rtl ? cursorX - wd.width / 2 : cursorX + wd.width / 2;
          ctx.translate(cx, y);
          ctx.scale(1.07, 1.07);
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
        ctx.restore();
        cursorX += rtl ? -(wd.width + spaceW) : wd.width + spaceW;
      }
    });

    if (secondaryLines.length) {
      ctx.font = `500 ${secondarySize}px ${fontStack}`;
      ctx.textAlign = 'center';
      ctx.direction = isRtlText(cue.secondaryText || '') ? 'rtl' : 'ltr';
      const secStartY = startY + padY + wordLines.length * lineHeight;
      secondaryLines.forEach((ln, idx) => {
        const y = secStartY + secLineH * (idx + 0.5);
        ctx.fillStyle = style.secondaryColor;
        if (style.outlineWidth > 0) {
          ctx.lineWidth = Math.max(2, Math.round(style.outlineWidth * 0.7));
          ctx.strokeStyle = style.outlineColor;
          ctx.strokeText(ln, w / 2, y);
        }
        ctx.fillText(ln, w / 2, y);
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
    ctx.font = `${fWeight} ${fSize}px ${fontStack}`;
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

  const padX = Math.round(effPrimarySize * 0.72);
  const padY = preset === 'notebook-paper' ? Math.round(effPrimarySize * 0.52) : Math.round(effPrimarySize * 0.38);
  const totalLinesH = renderLines.reduce((acc, l) => acc + l.lineHeight, 0);
  const blockH = totalLinesH + padY * 2;
  const startY = Math.max(12, Math.min(h - blockH - 12, h - blockH - bottomMargin)) + anim.offsetY;

  if (anim.scale !== 1) {
    const cy = startY + blockH / 2;
    ctx.translate(w / 2, cy);
    ctx.scale(anim.scale, anim.scale);
    ctx.translate(-w / 2, -cy);
  }

  let widest = 0;
  for (const l of renderLines) {
    ctx.font = `${l.isSecondary ? 500 : style.fontWeight} ${l.fontSize}px ${fontStack}`;
    widest = Math.max(widest, ctx.measureText(l.text).width);
  }

  const hasContainer =
    style.boxEnabled ||
    preset === 'glass-frost' ||
    preset === 'glass-indigo' ||
    preset === 'glass-dark' ||
    preset === 'gradient-pill' ||
    preset === 'gold-label' ||
    preset === 'notebook-paper';

  if (hasContainer && preset !== 'reels') {
    const boxW = Math.min(w - 16, widest + padX * 2);
    drawStyledContainer(ctx, (w - boxW) / 2, startY, boxW, blockH, style.boxRadius, style, w, h, bgCanvas);
  }

  let curY = startY + padY + (preset === 'notebook-paper' ? Math.round(effPrimarySize * 0.12) : 0);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let i = 0; i < renderLines.length; i++) {
    const l = renderLines[i];
    const yCenter = curY + l.lineHeight / 2;
    ctx.font = `${l.isSecondary ? 500 : style.fontWeight} ${l.fontSize}px ${fontStack}`;
    ctx.direction = l.rtl ? 'rtl' : 'ltr';

    if (style.boxEnabled && preset === 'reels' && !l.dimmed) {
      const tw = ctx.measureText(l.text).width;
      const pillW = Math.min(w - 16, tw + padX * 1.4);
      const pillH = l.lineHeight * 0.92;
      ctx.fillStyle = hexToRgba(l.isSecondary ? '#0f172a' : style.boxColor, style.boxOpacity);
      drawRoundedRect(ctx, (w - pillW) / 2, yCenter - pillH / 2, pillW, pillH, style.boxRadius);
      ctx.fill();
    }

    ctx.save();
    if (preset === 'neon-aura' && !l.dimmed) {
      // Multi-pass radiant neon aura glow
      ctx.shadowColor = style.highlightColor || '#4ade80';
      ctx.shadowBlur = 26;
      ctx.fillStyle = style.highlightColor || '#4ade80';
      ctx.fillText(l.text, w / 2, yCenter);
      ctx.shadowBlur = 12;
      ctx.fillStyle = l.color;
      ctx.fillText(l.text, w / 2, yCenter);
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
        ctx.strokeText(l.text, w / 2, yCenter);
      }
      ctx.fillText(l.text, w / 2, yCenter);
    }

    // Blinking typewriter caret on the last primary line
    if (preset === 'typewriter-cursor' && !l.isSecondary && i === renderLines.length - 1) {
      const blinkOn = Math.floor(effTime * 3.2) % 2 === 0;
      if (blinkOn) {
        const tw = ctx.measureText(l.text).width;
        const caretX = l.rtl ? w / 2 - tw / 2 - 6 : w / 2 + tw / 2 + 6;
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
  fitMode: CanvasFitMode = 'fit-blur'
) {
  if (aspectRatio === 'original') {
    ctx.drawImage(video, 0, 0, canvasW, canvasH);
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
    let canEncodeAudio = false;
    if (typeof AudioEncoder !== 'undefined' && typeof AudioData !== 'undefined') {
      try {
        const ac = new AudioContext();
        try {
          decodedAudio = await ac.decodeAudioData(await videoBlob.arrayBuffer());
          const aSup = await AudioEncoder.isConfigSupported({
            codec: 'mp4a.40.2',
            sampleRate: decodedAudio.sampleRate,
            numberOfChannels: Math.min(2, decodedAudio.numberOfChannels),
            bitrate: 128_000,
          }).catch(() => ({ supported: false }));
          canEncodeAudio = Boolean(aSup.supported);
        } finally {
          await ac.close().catch(() => {});
        }
      } catch {
        decodedAudio = null;
        canEncodeAudio = false;
      }
    }

    const audioChannels = decodedAudio ? Math.min(2, decodedAudio.numberOfChannels) : 2;
    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target,
      video: { codec: 'avc', width, height },
      audio:
        canEncodeAudio && decodedAudio
          ? { codec: 'aac', numberOfChannels: audioChannels, sampleRate: decodedAudio.sampleRate }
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
    if (canEncodeAudio && decodedAudio) {
      audioEncoder = new AudioEncoder({
        output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
        error: (e) => {
          encodeErr = e instanceof Error ? e : new Error(String(e));
        },
      });
      audioEncoder.configure({
        codec: 'mp4a.40.2',
        sampleRate: decodedAudio.sampleRate,
        numberOfChannels: audioChannels,
        bitrate: 128_000,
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

    const totalFrames = Math.max(1, Math.ceil(clipDur * fps));
    const frameDurationUs = Math.round(1_000_000 / fps);

    for (let i = 0; i < totalFrames; i++) {
      if (options.signal?.aborted) throw new Error('عملیات ساخت ویدیو لغو شد.');
      if (encodeErr) throw encodeErr;

      const t = Math.min(endSec, startSec + i / fps);
      await seekVideoPrecise(video, t);

      drawVideoFrameFitted(ctx, video, width, height, options.aspectRatio, options.canvasFitMode);
      if (bgCtx) bgCtx.drawImage(canvas, 0, 0);

      const cueIdx = cues.findIndex((c) => t >= c.start - 0.04 && t <= c.end + 0.06);
      const cue = cueIdx >= 0 ? cues[cueIdx] : null;
      const nextCue = cueIdx >= 0 && cueIdx + 1 < cues.length ? cues[cueIdx + 1] : null;
      drawSubtitleOnCanvas(ctx, width, height, cue, t, options.style, nextCue, bgCanvas);

      const frame = new VideoFrame(canvas, { timestamp: i * frameDurationUs, duration: frameDurationUs });
      videoEncoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
      frame.close();

      if (videoEncoder.encodeQueueSize > 8) {
        await videoEncoder.flush();
      }

      if (i % 4 === 0 || i === totalFrames - 1) {
        options.onProgress?.(Math.min(0.92, (i + 1) / totalFrames) * 0.92, t - startSec, clipDur, 'WebCodecs MP4');
      }
    }

    await videoEncoder.flush();
    videoEncoder.close();

    if (audioEncoder && decodedAudio) {
      // Apply offline Voice Denoise DSP + mix Caption SFX directly into exported MP4 audio!
      const processedAudio = await processAudioWithDenoiseAndSfx(decodedAudio, {
        denoise: Boolean(options.style.voiceDenoise),
        sfx: options.style.captionSfx || 'none',
        sfxVolume: options.style.sfxVolume ?? 0.35,
        cueStartTimesSec: cues.map((c) => c.start),
        trimStartSec: startSec,
        trimEndSec: endSec,
      });

      const sr = processedAudio.sampleRate;
      const chunkSamples = Math.min(4096, sr);

      for (let pos = 0; pos < processedAudio.length; pos += chunkSamples) {
        if (options.signal?.aborted) throw new Error('عملیات ساخت ویدیو لغو شد.');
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
      }
      await audioEncoder.flush();
      audioEncoder.close();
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

export async function burnSubtitlesToVideo(
  videoBlob: Blob,
  cues: SubtitleCue[],
  options: HardsubRenderOptions
): Promise<{ blob: Blob; ext: string }> {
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
  video.crossOrigin = 'anonymous';
  video.preload = 'auto';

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
    URL.revokeObjectURL(videoUrl);
    if (audioCtx) {
      await audioCtx.close().catch(() => {});
    }
  }
}
