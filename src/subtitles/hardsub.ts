// 100% Client-Side Offline Pro Hardsub Video Renderer
// Supports 6 Display Modes (Full, Chunk-by-Chunk, Word-by-Word, Progressive/Typewriter, Karaoke, Lyrics Scroll),
// Entrance Animations (None, Fade, Pop, Slide), Bilingual 2-color layout, Aspect Ratio Conversion, & Watermark.

import type { AspectRatioMode, SubtitleCue, SubtitleStyleConfig, TranscriptWord } from '../types';

export type HardsubBitrate = 'compact' | 'standard' | 'high';

export interface HardsubRenderOptions {
  style: SubtitleStyleConfig;
  aspectRatio: AspectRatioMode;
  bitrate: HardsubBitrate;
  onProgress?: (ratio: number, currentSec: number, totalSec: number) => void;
  signal?: AbortSignal;
}

interface TimedWord {
  text: string;
  start: number;
  end: number;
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

/**
 * Returns word-level timings for a cue's primary text.
 * Uses real TinyASR word timestamps when they match the current text, or generates smooth
 * character-weighted proportional timings for translated subtitles & imported SRT files!
 */
function getTimedWordsForCue(cue: SubtitleCue): TimedWord[] {
  const textWords = cue.text.replace(/\n+/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (!textWords.length) return [];

  if (cue.words && cue.words.length > 0) {
    const cleanRaw = cue.words.filter((w: TranscriptWord) => w.text && w.text !== '\n' && w.text !== '\n\n');
    // Use native ASR timings if text was not heavily replaced/translated
    if (cleanRaw.length === textWords.length) {
      return cleanRaw.map((w, i) => ({
        text: textWords[i],
        start: w.start,
        end: w.end > w.start ? w.end : w.start + 0.35,
      }));
    }
  }

  // Smooth proportional timing based on word length (+ small base weight per word)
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
  if (animation === 'fade') {
    return { alpha: easeOut, scale: 1, offsetY: 0 };
  }
  if (animation === 'pop') {
    // Subtle springy overshoot 0.86 -> 1.03 -> 1.0
    const scale = t < 0.7 ? 0.86 + (t / 0.7) * 0.17 : 1.03 - ((t - 0.7) / 0.3) * 0.03;
    return { alpha: Math.min(1, t * 1.6), scale, offsetY: 0 };
  }
  // 'slide'
  return { alpha: easeOut, scale: 1, offsetY: Math.round((1 - easeOut) * 18) };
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
  nextCue?: SubtitleCue | null
) {
  // 1) Optional Watermark
  if (style.watermarkText.trim()) {
    ctx.save();
    const wmSize = Math.max(14, Math.round(Math.min(w, h) * 0.026));
    ctx.font = `700 ${wmSize}px ${style.fontFamily}, Vazirmatn, sans-serif`;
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

  const displayMode = style.displayMode || (style.karaokeHighlight ? 'karaoke' : 'full');
  const baseDim = Math.min(w, h);
  const primarySize = Math.max(16, Math.min(82, Math.round(baseDim * (style.fontSizePct / 100))));
  const secondarySize = Math.max(14, Math.round(primarySize * 0.78));
  const maxWidth = w * (Math.max(50, Math.min(96, style.maxWidthPct)) / 100);
  const fontStack = `${style.fontFamily}, Vazirmatn, Tahoma, system-ui, sans-serif`;

  // Clamp effective time inside cue range when paused on a selected cue for preview
  const effTime =
    currentTime >= cue.start - 0.05 && currentTime <= cue.end + 0.08
      ? currentTime
      : cue.start + (cue.end - cue.start) * 0.45;

  const timedWords = getTimedWordsForCue(cue);

  // Determine active segment text & entrance timestamp depending on displayMode
  let activePrimaryText = cue.text;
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
      timedWords.find((wd) => effTime >= wd.start - 0.04 && effTime <= wd.end + 0.06) ||
      timedWords.find((wd) => effTime < wd.start) ||
      timedWords[timedWords.length - 1];
    activePrimaryText = chosen.text;
    segmentStartTime = chosen.start;
    activeWordsSubset = [chosen];
  } else if (displayMode === 'progressive' && timedWords.length > 0) {
    const visible = timedWords.filter((wd) => wd.start <= effTime + 0.04);
    const list = visible.length > 0 ? visible : [timedWords[0]];
    activePrimaryText = list.map((x) => x.text).join(' ');
    segmentStartTime = list[list.length - 1].start;
    activeWordsSubset = list;
  }

  const anim = computeAnimTransform(Math.max(0, effTime - segmentStartTime), style.animation);

  ctx.save();
  ctx.globalAlpha = anim.alpha;

  // Apply pop/slide around subtitle center
  const bottomMargin = Math.round(h * (style.yPositionPct / 100));

  // Karaoke mode (or Chunks with highlight when karaokeHighlight enabled)
  const useWordHighlight =
    (displayMode === 'karaoke' || (style.karaokeHighlight && displayMode === 'chunks')) &&
    timedWords.length > 0 &&
    timedWords.length <= 36;

  if (useWordHighlight) {
    const wordsToRender = activeWordsSubset || timedWords;
    ctx.font = `${style.fontWeight} ${primarySize}px ${fontStack}`;
    ctx.textBaseline = 'middle';
    const rtl = isRtlText(activePrimaryText);
    const lineHeight = Math.round(primarySize * 1.42);
    const spaceW = ctx.measureText(' ').width;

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
    const padX = Math.round(primarySize * 0.58);
    const padY = Math.round(primarySize * 0.34);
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
      ctx.fillStyle = hexToRgba(style.boxColor, style.boxOpacity);
      drawRoundedRect(ctx, (w - boxW) / 2, startY, boxW, blockH, style.boxRadius);
      ctx.fill();
    }

    wordLines.forEach((ln, lineIdx) => {
      const totalLineW = ln.reduce((acc, x) => acc + x.width, 0) + Math.max(0, ln.length - 1) * spaceW;
      const y = startY + padY + lineHeight * (lineIdx + 0.5);
      let cursorX = rtl ? (w + totalLineW) / 2 : (w - totalLineW) / 2;
      ctx.textAlign = rtl ? 'right' : 'left';
      ctx.direction = rtl ? 'rtl' : 'ltr';

      for (const wd of ln) {
        const isActive = effTime >= wd.start - 0.04 && effTime <= wd.end + 0.06;
        ctx.save();
        if (isActive && !style.boxEnabled) {
          // Subtle active word highlight pill when no outer box
          const pillPadX = Math.round(primarySize * 0.22);
          const pillH = Math.round(primarySize * 1.18);
          const px = rtl ? cursorX - wd.width - pillPadX : cursorX - pillPadX;
          ctx.fillStyle = hexToRgba(style.highlightColor, 0.24);
          drawRoundedRect(ctx, px, y - pillH / 2, wd.width + pillPadX * 2, pillH, Math.round(primarySize * 0.22));
          ctx.fill();
        }
        if (style.outlineWidth > 0) {
          ctx.lineJoin = 'round';
          ctx.lineWidth = Math.max(2, Math.round(style.outlineWidth * (primarySize / 34)));
          ctx.strokeStyle = style.outlineColor;
        }
        if (style.shadowBlur > 0) {
          ctx.shadowColor = 'rgba(0,0,0,0.88)';
          ctx.shadowBlur = style.shadowBlur;
        }
        ctx.fillStyle = isActive ? style.highlightColor : style.textColor;
        if (style.outlineWidth > 0) ctx.strokeText(wd.text, cursorX, y);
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

  // Standard, Chunks, Word-by-Word, Progressive, Bilingual, and Scroll-Lines (Lyrics) layout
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

  // Slightly punchier size in single-word mode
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
        lineHeight: Math.round(fSize * 1.42),
        color: blk.dimmed ? 'rgba(226, 232, 240, 0.58)' : blk.isSecondary ? style.secondaryColor : style.textColor,
      });
    }
  }

  if (!renderLines.length) {
    ctx.restore();
    return;
  }

  const padX = Math.round(effPrimarySize * 0.62);
  const padY = Math.round(effPrimarySize * 0.36);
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

  if (style.boxEnabled && style.preset !== 'reels') {
    const boxW = Math.min(w - 16, widest + padX * 2);
    ctx.fillStyle = hexToRgba(style.boxColor, style.boxOpacity);
    drawRoundedRect(ctx, (w - boxW) / 2, startY, boxW, blockH, style.boxRadius);
    ctx.fill();
  }

  let curY = startY + padY;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let i = 0; i < renderLines.length; i++) {
    const l = renderLines[i];
    const yCenter = curY + l.lineHeight / 2;
    ctx.font = `${l.isSecondary ? 500 : style.fontWeight} ${l.fontSize}px ${fontStack}`;
    ctx.direction = l.rtl ? 'rtl' : 'ltr';

    if (style.boxEnabled && style.preset === 'reels' && !l.dimmed) {
      const tw = ctx.measureText(l.text).width;
      const pillW = Math.min(w - 16, tw + padX * 1.6);
      const pillH = l.lineHeight * 0.92;
      ctx.fillStyle = hexToRgba(l.isSecondary ? '#0f172a' : style.boxColor, style.boxOpacity);
      drawRoundedRect(ctx, (w - pillW) / 2, yCenter - pillH / 2, pillW, pillH, style.boxRadius);
      ctx.fill();
    }

    ctx.save();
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
  aspectRatio: AspectRatioMode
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
  ctx.save();
  ctx.filter = 'blur(26px) brightness(0.42)';
  ctx.drawImage(video, (canvasW - bgW) / 2, (canvasH - bgH) / 2, bgW, bgH);
  ctx.restore();

  const containScale = Math.min(canvasW / vw, canvasH / vh);
  const fgW = vw * containScale;
  const fgH = vh * containScale;
  ctx.drawImage(video, (canvasW - fgW) / 2, (canvasH - fgH) / 2, fgW, fgH);
}

export async function burnSubtitlesToVideo(
  videoBlob: Blob,
  cues: SubtitleCue[],
  options: HardsubRenderOptions
): Promise<{ blob: Blob; ext: string }> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('مرورگر این دستگاه از ضبط ویدیو (MediaRecorder) پشتیبانی نمی‌کند.');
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

    const onAbort = () => {
      video.pause();
      if (recorder.state !== 'inactive') recorder.stop();
    };
    options.signal?.addEventListener('abort', onAbort, { once: true });

    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;

    const renderLoop = () => {
      if (video.paused || video.ended || options.signal?.aborted) return;
      drawVideoFrameFitted(ctx, video, width, height, options.aspectRatio);
      const t = video.currentTime;
      const cueIdx = cues.findIndex((c) => t >= c.start - 0.04 && t <= c.end + 0.06);
      const cue = cueIdx >= 0 ? cues[cueIdx] : null;
      const nextCue = cueIdx >= 0 && cueIdx + 1 < cues.length ? cues[cueIdx + 1] : null;
      drawSubtitleOnCanvas(ctx, width, height, cue, t, options.style, nextCue);
      options.onProgress?.(Math.min(0.99, t / duration), t, duration);
      rafId = requestAnimationFrame(renderLoop);
    };

    recorder.start(250);
    video.currentTime = 0;
    await video.play();
    renderLoop();

    await new Promise<void>((resolve) => {
      video.onended = () => resolve();
      if (options.signal?.aborted) resolve();
      options.signal?.addEventListener('abort', () => resolve(), { once: true });
    });

    cancelAnimationFrame(rafId);

    if (!options.signal?.aborted) {
      drawVideoFrameFitted(ctx, video, width, height, options.aspectRatio);
      options.onProgress?.(1, duration, duration);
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
