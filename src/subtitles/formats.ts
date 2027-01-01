import type { SubtitleCue, SubtitleStyleConfig, TranscriptWord } from '../types';

export function isVideoFile(file: { type?: string; name?: string }): boolean {
  if (file.type?.startsWith('video/')) return true;
  if (file.name && /\.(mp4|mov|webm|m4v|mkv|avi|3gp|ogv)$/i.test(file.name)) return true;
  return false;
}

export function isSubtitleFile(file: { name?: string }): boolean {
  return Boolean(file.name && /\.(srt|vtt|ass|ssa|sbv)$/i.test(file.name));
}

export function formatSrtTime(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const totalMs = Math.round(safe * 1000);
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const s = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const m = totalMin % 60;
  const h = Math.floor(totalMin / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function formatVttTime(sec: number): string {
  return formatSrtTime(sec).replace(',', '.');
}

export function formatAssTime(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const totalCs = Math.round(safe * 100);
  const cs = totalCs % 100;
  const totalSec = Math.floor(totalCs / 100);
  const s = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const m = totalMin % 60;
  const h = Math.floor(totalMin / 60);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function formatShortTime(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const whole = Math.floor(safe);
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = whole % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function parseTimecode(raw: string): number | null {
  const s = raw.trim().replace(',', '.');
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  const parts = s.split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n))) return null;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return null;
}

function stripTags(text: string): string {
  return text
    .replace(/\{\\[^}]*\}/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\\N/g, '\n')
    .replace(/\\n/g, '\n')
    .trim();
}

/**
 * Parses SRT, WebVTT, or ASS/SSA subtitle text into structured SubtitleCue[].
 */
export function parseSubtitleText(raw: string): SubtitleCue[] {
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  // ASS / SSA detection
  if (/^\[Events\]/m.test(text) && /^Dialogue:/m.test(text)) {
    const cues: SubtitleCue[] = [];
    for (const line of text.split('\n')) {
      if (!line.startsWith('Dialogue:')) continue;
      const body = line.slice('Dialogue:'.length).trim();
      const cols = body.split(',');
      if (cols.length < 10) continue;
      const start = parseTimecode(cols[1]);
      const end = parseTimecode(cols[2]);
      const content = stripTags(cols.slice(9).join(','));
      if (start !== null && end !== null && content) {
        cues.push({ id: cues.length + 1, start, end: Math.max(start + 0.2, end), text: content });
      }
    }
    cues.sort((a, b) => a.start - b.start);
    return cues.map((c, idx) => ({ ...c, id: idx + 1 }));
  }

  // SRT / WebVTT parser
  const lines = text.split('\n');
  const cues: SubtitleCue[] = [];
  const timeRe = /(\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}\s*-->\s*(\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}/;

  let i = 0;
  while (i < lines.length) {
    const line = lines[i].trim();
    if (timeRe.test(line)) {
      const [startStr, rest] = line.split('-->');
      const endStr = (rest || '').trim().split(/\s+/)[0];
      const start = parseTimecode(startStr);
      const end = parseTimecode(endStr);
      i++;
      const textLines: string[] = [];
      while (i < lines.length && lines[i].trim() !== '') {
        textLines.push(lines[i]);
        i++;
      }
      const content = stripTags(textLines.join('\n'));
      if (start !== null && end !== null && content) {
        cues.push({
          id: cues.length + 1,
          start: Number(start.toFixed(3)),
          end: Number(Math.max(start + 0.2, end).toFixed(3)),
          text: content,
        });
      }
    } else {
      i++;
    }
  }

  cues.sort((a, b) => a.start - b.start);
  return cues.map((c, idx) => ({ ...c, id: idx + 1 }));
}

function joinWordsText(words: TranscriptWord[]): string {
  let out = '';
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w.text === '\n' || w.text === '\n\n') continue;
    out += (i > 0 && !w.join ? ' ' : '') + w.text;
  }
  return out.trim();
}

const SENTENCE_END_RE = /[.!؟?؛。！？]$/;
const CLAUSE_END_RE = /[،,؛:]$/;

export type CueSegmentPreset = 'standard' | 'reels' | 'short';

export function buildSubtitleCues(
  words: TranscriptWord[],
  durationSec = 0,
  preset: CueSegmentPreset = 'standard'
): SubtitleCue[] {
  const cfg =
    preset === 'reels'
      ? { maxChars: 24, maxWords: 4, maxCueSec: 2.2, pauseGapSec: 0.5 }
      : preset === 'short'
        ? { maxChars: 42, maxWords: 7, maxCueSec: 3.6, pauseGapSec: 0.65 }
        : { maxChars: 66, maxWords: 12, maxCueSec: 5.2, pauseGapSec: 0.85 };

  const clean = words.filter((w) => w && typeof w.text === 'string' && w.text.length > 0);
  if (!clean.length) return [];

  const cues: SubtitleCue[] = [];
  let bucket: TranscriptWord[] = [];

  const flush = (nextStart?: number) => {
    const text = joinWordsText(bucket);
    if (!text) {
      bucket = [];
      return;
    }
    const first = bucket[0];
    const last = bucket[bucket.length - 1];
    const start = Math.max(0, first.start || 0);
    let end =
      typeof last.end === 'number' && last.end > last.start
        ? last.end
        : Math.max(start + 0.8, (last.start || start) + Math.min(1.4, Math.max(0.4, last.text.length * 0.08)));

    if (typeof nextStart === 'number' && nextStart > start + 0.2) {
      end = Math.min(end, Math.max(start + 0.3, nextStart - 0.03));
    }
    if (durationSec > 0 && end > durationSec) {
      end = Math.max(start + 0.25, durationSec);
    }

    cues.push({
      id: cues.length + 1,
      start: Number(start.toFixed(3)),
      end: Number(end.toFixed(3)),
      text,
      words: bucket.map((w) => ({ ...w })),
    });
    bucket = [];
  };

  for (let i = 0; i < clean.length; i++) {
    const w = clean[i];
    if (w.text === '\n' || w.text === '\n\n') {
      if (bucket.length) {
        const nextWord = clean.slice(i + 1).find((x) => x.text !== '\n' && x.text !== '\n\n');
        flush(nextWord?.start);
      }
      continue;
    }

    if (bucket.length > 0) {
      const prev = bucket[bucket.length - 1];
      const prevEnd = typeof prev.end === 'number' && prev.end > prev.start ? prev.end : prev.start + 0.35;
      if ((w.start || 0) - prevEnd >= cfg.pauseGapSec) {
        flush(w.start);
      }
    }

    bucket.push(w);

    const nextWord = clean.slice(i + 1).find((x) => x.text !== '\n' && x.text !== '\n\n');
    const curText = joinWordsText(bucket);
    const spanSec = (w.start || 0) - (bucket[0].start || 0);
    const endsSentence = SENTENCE_END_RE.test(w.text);
    const endsClause = CLAUSE_END_RE.test(w.text);

    if (
      endsSentence ||
      curText.length >= cfg.maxChars ||
      bucket.length >= cfg.maxWords ||
      spanSec >= cfg.maxCueSec ||
      (endsClause && (curText.length >= cfg.maxChars * 0.6 || bucket.length >= Math.floor(cfg.maxWords * 0.65)))
    ) {
      flush(nextWord?.start);
    }
  }

  if (bucket.length) flush();

  for (let i = 0; i < cues.length - 1; i++) {
    if (cues[i].end > cues[i + 1].start) {
      cues[i].end = Math.max(cues[i].start + 0.15, Number((cues[i + 1].start - 0.03).toFixed(3)));
    }
  }

  return cues;
}

/**
 * Injects Unicode BiDi control marks (RLE + RLM + PDF) on RTL lines so mixed Persian + English
 * text and punctuation display cleanly in VLC, Smart TVs, and Adobe Premiere.
 */
export function applyBidiRtlFix(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (/[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(trimmed)) {
        // Strip existing RLE/PDF first to stay idempotent
        const clean = trimmed.replace(/[\u202A-\u202E\u200F]/g, '');
        return `\u202B\u200F${clean}\u200F\u202C`;
      }
      return line;
    })
    .join('\n');
}

function formatCueCombinedText(
  cue: SubtitleCue,
  order: 'translated-top' | 'original-top' = 'translated-top',
  bidiFix = false
): string {
  const prefix = cue.speaker && cue.speaker !== '1' ? '- ' : '';
  const main = `${prefix}${cue.text}`;
  const combined = !cue.secondaryText
    ? main
    : order === 'original-top'
      ? `${cue.secondaryText}\n${main}`
      : `${main}\n${cue.secondaryText}`;
  return bidiFix ? applyBidiRtlFix(combined) : combined;
}

export function cuesToSrt(
  cues: SubtitleCue[],
  order: 'translated-top' | 'original-top' = 'translated-top',
  bidiFix = false
): string {
  const body = cues
    .map((c, idx) => `${idx + 1}\r\n${formatSrtTime(c.start)} --> ${formatSrtTime(c.end)}\r\n${formatCueCombinedText(c, order, bidiFix)}\r\n`)
    .join('\r\n');
  return '\uFEFF' + body;
}

export function cuesToVtt(
  cues: SubtitleCue[],
  order: 'translated-top' | 'original-top' = 'translated-top',
  bidiFix = false
): string {
  const body = cues
    .map((c) => `${formatVttTime(c.start)} --> ${formatVttTime(c.end)}\n${formatCueCombinedText(c, order, bidiFix)}\n`)
    .join('\n');
  return `WEBVTT\n\n${body}`;
}

function hexToAssColor(hex: string, alpha = 1): string {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.padEnd(6, '0');
  const r = full.slice(0, 2);
  const g = full.slice(2, 4);
  const b = full.slice(4, 6);
  // ASS alpha: 00 = opaque, FF = transparent
  const a = Math.round((1 - Math.max(0, Math.min(1, alpha))) * 255)
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
  return `&H${a}${b}${g}${r}`.toUpperCase();
}

/**
 * Generates styled Advanced SubStation Alpha (.ass) preserving font, colors, box/outline, position & bilingual tracks.
 */
export function cuesToAss(cues: SubtitleCue[], style: SubtitleStyleConfig, title = 'Zirnegar'): string {
  const playResX = 1920;
  const playResY = 1080;
  const fontSize = Math.round((style.fontSizePct / 100) * playResY * 1.15);
  const secondarySize = Math.round(fontSize * 0.8);
  const marginV = Math.round((style.yPositionPct / 100) * playResY);
  const borderStyle = style.boxEnabled ? 3 : 1;
  const primaryCol = hexToAssColor(style.textColor, 1);
  const secondaryCol = hexToAssColor(style.secondaryColor, 1);
  const outlineCol = style.boxEnabled
    ? hexToAssColor(style.boxColor, style.boxOpacity)
    : hexToAssColor(style.outlineColor, 1);
  const backCol = hexToAssColor(style.boxColor, style.boxEnabled ? style.boxOpacity : 0.6);
  const outlineVal = style.boxEnabled ? 12 : Math.max(0, Math.round(style.outlineWidth * 0.7));
  const shadowVal = style.boxEnabled ? 0 : Math.min(6, Math.round(style.shadowBlur * 0.35));
  const boldFlag = style.fontWeight >= 700 ? -1 : 0;

  const header = [
    '[Script Info]',
    `Title: ${title}`,
    'ScriptType: v4.00+',
    `PlayResX: ${playResX}`,
    `PlayResY: ${playResY}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Primary,${style.fontFamily},${fontSize},${primaryCol},${primaryCol},${outlineCol},${backCol},${boldFlag},0,0,0,100,100,0,0,${borderStyle},${outlineVal},${shadowVal},2,60,60,${marginV},1`,
    `Style: Secondary,${style.fontFamily},${secondarySize},${secondaryCol},${secondaryCol},${outlineCol},${backCol},0,0,0,0,100,100,0,0,${borderStyle},${outlineVal},${shadowVal},2,60,60,${Math.max(18, marginV - 10)},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  const events: string[] = [];
  for (const c of cues) {
    const start = formatAssTime(c.start);
    const end = formatAssTime(c.end);
    const overrideTags: string[] = [];
    if (c.customYPos === 'top') overrideTags.push('\\an8');
    const overrideColor =
      c.customColor || (c.speaker === '2' ? '#38bdf8' : c.speaker === '3' ? '#4ade80' : undefined);
    if (overrideColor) overrideTags.push(`\\c${hexToAssColor(overrideColor, 1)}`);
    const tagPrefix = overrideTags.length ? `{${overrideTags.join('')}}` : '';
    const spkDash = c.speaker && c.speaker !== '1' ? '- ' : '';
    const primaryTxt = `${tagPrefix}${spkDash}${c.text.replace(/\n/g, '\\N')}`;
    if (c.secondaryText) {
      const secTxt = c.secondaryText.replace(/\n/g, '\\N');
      if (style.bilingualOrder === 'original-top') {
        events.push(`Dialogue: 0,${start},${end},Primary,,0,0,0,,{\\rSecondary}${secTxt}\\N{\\rPrimary}${primaryTxt}`);
      } else {
        events.push(`Dialogue: 0,${start},${end},Primary,,0,0,0,,${primaryTxt}\\N{\\rSecondary}${secTxt}`);
      }
    } else {
      events.push(`Dialogue: 0,${start},${end},Primary,,0,0,0,,${primaryTxt}`);
    }
  }

  return '\uFEFF' + [...header, ...events].join('\r\n') + '\r\n';
}

export function cuesToPlainText(cues: SubtitleCue[], withTimestamps: boolean): string {
  if (!withTimestamps) {
    return cues.map((c) => (c.secondaryText ? `${c.text} (${c.secondaryText})` : c.text)).join('\n');
  }
  return cues
    .map((c) => `[${formatShortTime(c.start)} - ${formatShortTime(c.end)}] ${c.text}${c.secondaryText ? ' | ' + c.secondaryText : ''}`)
    .join('\n');
}

// ---------- Pro Timing & Bulk Edit Helpers ----------

export function shiftCues(cues: SubtitleCue[], deltaSec: number): SubtitleCue[] {
  return cues.map((c, idx) => {
    const start = Math.max(0, Number((c.start + deltaSec).toFixed(3)));
    const end = Math.max(start + 0.2, Number((c.end + deltaSec).toFixed(3)));
    const words = c.words?.map((w) => ({
      ...w,
      start: Math.max(0, Number((w.start + deltaSec).toFixed(3))),
      end: Math.max(0, Number((w.end + deltaSec).toFixed(3))),
    }));
    return { ...c, id: idx + 1, start, end, words };
  });
}

export function stretchCues(cues: SubtitleCue[], factor: number): SubtitleCue[] {
  if (!Number.isFinite(factor) || factor <= 0.1 || factor > 10) return cues;
  return cues.map((c, idx) => {
    const start = Math.max(0, Number((c.start * factor).toFixed(3)));
    const end = Math.max(start + 0.2, Number((c.end * factor).toFixed(3)));
    const words = c.words?.map((w) => ({
      ...w,
      start: Math.max(0, Number((w.start * factor).toFixed(3))),
      end: Math.max(0, Number((w.end * factor).toFixed(3))),
    }));
    return { ...c, id: idx + 1, start, end, words };
  });
}

export function fixOverlapsAndGaps(cues: SubtitleCue[], maxDurationSec?: number): SubtitleCue[] {
  const sorted = [...cues].sort((a, b) => a.start - b.start).map((c) => ({ ...c }));
  for (let i = 0; i < sorted.length; i++) {
    const cur = sorted[i];
    cur.start = Math.max(0, Number(cur.start.toFixed(3)));
    if (cur.end < cur.start + 0.65) {
      cur.end = Number((cur.start + 0.65).toFixed(3));
    }
    const next = sorted[i + 1];
    if (next) {
      if (cur.end > next.start - 0.03) {
        cur.end = Number(Math.max(cur.start + 0.25, next.start - 0.03).toFixed(3));
      } else if (next.start - cur.end < 0.12) {
        // Close tiny flicker gaps under 120ms
        cur.end = Number(Math.max(cur.start + 0.25, next.start - 0.02).toFixed(3));
      }
    }
    if (maxDurationSec && maxDurationSec > 0 && cur.end > maxDurationSec) {
      cur.end = Number(Math.max(cur.start + 0.2, maxDurationSec).toFixed(3));
    }
    cur.id = i + 1;
  }
  return sorted;
}

export function mergeCueWithNext(cues: SubtitleCue[], index: number): SubtitleCue[] {
  if (index < 0 || index >= cues.length - 1) return cues;
  const a = cues[index];
  const b = cues[index + 1];
  const merged: SubtitleCue = {
    id: a.id,
    start: a.start,
    end: Math.max(a.end, b.end),
    text: `${a.text} ${b.text}`.replace(/\s+/g, ' ').trim(),
    secondaryText:
      a.secondaryText || b.secondaryText
        ? `${a.secondaryText || ''} ${b.secondaryText || ''}`.replace(/\s+/g, ' ').trim()
        : undefined,
    words: a.words && b.words ? [...a.words, ...b.words] : undefined,
  };
  return [...cues.slice(0, index), merged, ...cues.slice(index + 2)].map((c, idx) => ({ ...c, id: idx + 1 }));
}

export function splitCue(cues: SubtitleCue[], index: number): SubtitleCue[] {
  if (index < 0 || index >= cues.length) return cues;
  const cur = cues[index];
  const parts = cur.text.trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return cues;
  const mid = Math.ceil(parts.length / 2);
  const firstText = parts.slice(0, mid).join(' ');
  const secondText = parts.slice(mid).join(' ');
  const ratio = firstText.length / Math.max(1, firstText.length + secondText.length);
  const span = Math.max(0.4, cur.end - cur.start);
  const splitTime = Number((cur.start + span * ratio).toFixed(3));

  let secFirst: string | undefined;
  let secSecond: string | undefined;
  if (cur.secondaryText) {
    const sp = cur.secondaryText.trim().split(/\s+/).filter(Boolean);
    if (sp.length >= 2) {
      const sm = Math.ceil(sp.length / 2);
      secFirst = sp.slice(0, sm).join(' ');
      secSecond = sp.slice(sm).join(' ');
    } else {
      secFirst = cur.secondaryText;
    }
  }

  const first: SubtitleCue = {
    id: cur.id,
    start: cur.start,
    end: Math.max(cur.start + 0.15, Number((splitTime - 0.02).toFixed(3))),
    text: firstText,
    secondaryText: secFirst,
    words: cur.words?.filter((w) => w.start < splitTime),
  };
  const second: SubtitleCue = {
    id: cur.id + 1,
    start: splitTime,
    end: Math.max(splitTime + 0.15, cur.end),
    text: secondText,
    secondaryText: secSecond,
    words: cur.words?.filter((w) => w.start >= splitTime),
  };
  return [...cues.slice(0, index), first, second, ...cues.slice(index + 1)].map((c, idx) => ({ ...c, id: idx + 1 }));
}

export function insertCueAt(cues: SubtitleCue[], atSec: number): SubtitleCue[] {
  const start = Math.max(0, Number(atSec.toFixed(3)));
  const end = Number((start + 2.2).toFixed(3));
  const next = [...cues, { id: cues.length + 1, start, end, text: 'زیرنویس جدید...' }];
  next.sort((a, b) => a.start - b.start);
  return next.map((c, idx) => ({ ...c, id: idx + 1 }));
}

export function findAndReplaceCues(
  cues: SubtitleCue[],
  find: string,
  replace: string,
  caseSensitive = false
): { cues: SubtitleCue[]; count: number } {
  if (!find) return { cues, count: 0 };
  const escaped = find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(escaped, caseSensitive ? 'g' : 'gi');
  let count = 0;
  const next = cues.map((c) => {
    const m1 = c.text.match(re);
    const m2 = c.secondaryText?.match(re);
    if (!m1 && !m2) return c;
    count += (m1?.length || 0) + (m2?.length || 0);
    return {
      ...c,
      text: c.text.replace(re, replace),
      secondaryText: c.secondaryText ? c.secondaryText.replace(re, replace) : undefined,
    };
  });
  return { cues: next, count };
}

export interface CueQualityReport {
  duration: number;
  cps: number;
  charCount: number;
  issues: Array<'overlap' | 'fast' | 'long' | 'short'>;
}

export function analyzeCueQuality(cue: SubtitleCue, nextCue?: SubtitleCue): CueQualityReport {
  const duration = Math.max(0.05, cue.end - cue.start);
  const charCount = cue.text.replace(/\s+/g, ' ').trim().length;
  const cps = charCount / duration;
  const issues: Array<'overlap' | 'fast' | 'long' | 'short'> = [];
  if (nextCue && cue.end > nextCue.start + 0.005) issues.push('overlap');
  if (cps > 24 && charCount > 12) issues.push('fast');
  if (charCount > 84) issues.push('long');
  if (duration < 0.55) issues.push('short');
  return { duration, cps: Number(cps.toFixed(1)), charCount, issues };
}

/**
 * Strips trailing/inline punctuation (periods, commas, semicolons) for crisp Captiono-style Reels captions.
 */
export function stripSubtitlePunctuation(cues: SubtitleCue[]): SubtitleCue[] {
  const cleanLine = (s: string) =>
    s
      .replace(/[.,،؛:;!؟?…«»"']/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
  return cues.map((c) => ({
    ...c,
    text: cleanLine(c.text) || c.text,
    secondaryText: c.secondaryText ? cleanLine(c.secondaryText) : undefined,
    words: c.words?.map((w) => ({ ...w, text: w.text.replace(/[.,،؛:;!؟?…«»"']/g, '') })).filter((w) => w.text.length > 0),
  }));
}

export function mergeSelectedCues(cues: SubtitleCue[], selectedIds: Set<number>): SubtitleCue[] {
  const picked = cues.filter((c) => selectedIds.has(c.id));
  if (picked.length < 2) return cues;
  picked.sort((a, b) => a.start - b.start);
  const merged: SubtitleCue = {
    id: picked[0].id,
    start: picked[0].start,
    end: Math.max(...picked.map((p) => p.end)),
    text: picked.map((p) => p.text.trim()).filter(Boolean).join(' '),
    secondaryText: picked.some((p) => p.secondaryText)
      ? picked.map((p) => p.secondaryText?.trim() || '').filter(Boolean).join(' ')
      : undefined,
    words: picked.every((p) => p.words) ? picked.flatMap((p) => p.words || []) : undefined,
  };
  let inserted = false;
  const out: SubtitleCue[] = [];
  for (const c of cues) {
    if (selectedIds.has(c.id)) {
      if (!inserted) {
        out.push(merged);
        inserted = true;
      }
    } else {
      out.push(c);
    }
  }
  return out.map((c, idx) => ({ ...c, id: idx + 1 }));
}

export function shiftSelectedCues(cues: SubtitleCue[], selectedIds: Set<number>, deltaSec: number): SubtitleCue[] {
  return cues.map((c) => {
    if (!selectedIds.has(c.id)) return c;
    const start = Math.max(0, Number((c.start + deltaSec).toFixed(3)));
    const end = Math.max(start + 0.2, Number((c.end + deltaSec).toFixed(3)));
    return { ...c, start, end };
  });
}

/**
 * Exports ONLY the primary or ONLY the secondary track as a clean standalone SRT
 * (ideal for uploading separate Persian + English CC tracks to YouTube!).
 */
export function cuesToSingleTrackSrt(
  cues: SubtitleCue[],
  track: 'primary' | 'secondary',
  bidiFix = false
): string {
  const body = cues
    .map((c, idx) => {
      const raw = track === 'secondary' ? (c.secondaryText || c.text) : c.text;
      const text = bidiFix ? applyBidiRtlFix(raw) : raw;
      return `${idx + 1}\r\n${formatSrtTime(c.start)} --> ${formatSrtTime(c.end)}\r\n${text}\r\n`;
    })
    .join('\r\n');
  return '\uFEFF' + body;
}

/**
 * 1-Click Netflix/YouTube Readability & CPS Auto-Balancer!
 * - Splits cues longer than 76 characters into two evenly balanced cues
 * - Wraps cues > 40 chars cleanly across 2 balanced lines
 * - Extends ultra-short flashes (< 0.85s) into available following gap without causing overlaps
 */
export function autoFixCueReadability(cues: SubtitleCue[], durationSec = 0): { cues: SubtitleCue[]; fixedCount: number } {
  let fixedCount = 0;
  const expanded: SubtitleCue[] = [];

  for (const cue of cues) {
    const clean = cue.text.replace(/\s+/g, ' ').trim();
    const words = clean.split(' ').filter(Boolean);
    const span = Math.max(0.25, cue.end - cue.start);

    if (clean.length > 76 && words.length >= 6 && span >= 1.3) {
      // Split into two balanced cues at midpoint
      const mid = Math.ceil(words.length / 2);
      const tMid = Number((cue.start + span * (mid / words.length)).toFixed(3));
      const p1 = words.slice(0, mid).join(' ');
      const p2 = words.slice(mid).join(' ');
      const wMid = cue.words ? Math.ceil(cue.words.length / 2) : 0;
      expanded.push({
        ...cue,
        end: Math.max(cue.start + 0.4, Number((tMid - 0.03).toFixed(3))),
        text: p1,
        words: cue.words ? cue.words.slice(0, wMid) : undefined,
      });
      expanded.push({
        ...cue,
        start: tMid,
        text: p2,
        words: cue.words ? cue.words.slice(wMid) : undefined,
      });
      fixedCount++;
    } else if (!cue.text.includes('\n') && clean.length > 42 && words.length >= 4) {
      // Balance into 2 visually even lines
      let bestSplit = Math.ceil(words.length / 2);
      let bestDiff = Infinity;
      for (let k = 1; k < words.length; k++) {
        const l1 = words.slice(0, k).join(' ').length;
        const l2 = words.slice(k).join(' ').length;
        const diff = Math.abs(l1 - l2);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestSplit = k;
        }
      }
      expanded.push({
        ...cue,
        text: `${words.slice(0, bestSplit).join(' ')}\n${words.slice(bestSplit).join(' ')}`,
      });
      fixedCount++;
    } else {
      expanded.push({ ...cue });
    }
  }

  // Extend ultra-short cues (< 0.85s) or fast CPS cues into safe trailing gap
  for (let i = 0; i < expanded.length; i++) {
    const cur = expanded[i];
    const next = expanded[i + 1];
    const maxEnd = next ? Math.max(cur.end, next.start - 0.04) : durationSec > cur.end ? Math.min(durationSec, cur.end + 1.5) : cur.end + 0.8;
    const dur = cur.end - cur.start;
    const chars = cur.text.replace(/\s+/g, '').length;
    const neededDur = Math.max(0.9, chars / 20);
    if ((dur < 0.85 || chars / Math.max(0.2, dur) > 22) && maxEnd > cur.end + 0.05) {
      const targetEnd = Math.min(maxEnd, cur.start + neededDur);
      if (targetEnd > cur.end + 0.04) {
        cur.end = Number(targetEnd.toFixed(3));
        fixedCount++;
      }
    }
    if (next && cur.end > next.start - 0.03) {
      cur.end = Math.max(cur.start + 0.25, Number((next.start - 0.03).toFixed(3)));
    }
  }

  return {
    cues: expanded.map((c, idx) => ({ ...c, id: idx + 1 })),
    fixedCount,
  };
}
