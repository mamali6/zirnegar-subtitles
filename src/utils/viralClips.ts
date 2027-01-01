import type { SubtitleCue } from '../types';
import { formatShortTime } from '../subtitles/formats';

export interface ViralClipSuggestion {
  id: string;
  startSec: number;
  endSec: number;
  durationSec: number;
  hookTitle: string;
  score: number; // 70..99
  reasonFa: string;
  reasonEn: string;
}

export interface VideoChapter {
  timeSec: number;
  label: string;
  formattedTime: string;
}

const HOOK_KEYWORDS_FA = [
  'ترفند',
  'راز',
  'مهم',
  'اشتباه',
  'چرا',
  'چطور',
  'چگونه',
  'نکته',
  'بهترین',
  'هشدار',
  'رایگان',
  'سریع',
  'حقیقت',
  'تفاوت',
  'اولین',
  'فقط',
  'اصلا',
  'هیچوقت',
  'باور',
];

const HOOK_KEYWORDS_EN = [
  'secret',
  'mistake',
  'why',
  'how',
  'best',
  'never',
  'always',
  'trick',
  'tip',
  'truth',
  'stop',
  'watch',
  'free',
  'crazy',
  'biggest',
  'warning',
  'actually',
];

function scoreWindow(cues: SubtitleCue[]): { score: number; hasQuestion: boolean; hasHookWord: boolean; wps: number } {
  const fullText = cues.map((c) => c.text).join(' ').toLowerCase();
  const words = fullText.split(/\s+/).filter(Boolean);
  const start = cues[0]?.start ?? 0;
  const end = cues[cues.length - 1]?.end ?? start + 1;
  const dur = Math.max(1, end - start);
  const wps = words.length / dur;

  const hasQuestion = /[؟?]/.test(fullText);
  const hasNumbers = /[\d۰-۹]/.test(fullText);
  const firstCueLower = (cues[0]?.text || '').toLowerCase();
  const hasHookWord =
    HOOK_KEYWORDS_FA.some((k) => firstCueLower.includes(k) || fullText.includes(k)) ||
    HOOK_KEYWORDS_EN.some((k) => firstCueLower.includes(k) || fullText.includes(k));

  let score = 72;
  if (hasHookWord) score += 11;
  if (hasQuestion) score += 7;
  if (hasNumbers) score += 4;
  if (wps >= 1.8 && wps <= 3.6) score += 5; // energetic speaking cadence
  if (dur >= 22 && dur <= 58) score += 4; // ideal Reels/Shorts duration
  return { score: Math.min(99, Math.round(score)), hasQuestion, hasHookWord, wps };
}

function makeHookTitle(cues: SubtitleCue[]): string {
  for (const c of cues.slice(0, 3)) {
    const clean = c.text.replace(/\s+/g, ' ').trim();
    if (clean.length >= 12) {
      return clean.length > 52 ? clean.slice(0, 52).trim() + '…' : clean;
    }
  }
  return (cues[0]?.text || 'کلیپ برگزیده').slice(0, 48);
}

/**
 * Offline OpusClip-style Viral Shorts/Reels Clip Finder!
 * Scans transcript cues to suggest 3-6 punchy, self-contained 20-58s clips with hook titles & scores.
 */
export function suggestViralClipsOffline(
  cues: SubtitleCue[],
  totalDurationSec: number
): ViralClipSuggestion[] {
  const active = cues.filter((c) => !c.hidden && c.text.trim());
  if (active.length < 3 || totalDurationSec < 22) return [];

  const targetLen = totalDurationSec < 75 ? 25 : 42;
  const minLen = 15;
  const maxLen = 58;
  const candidates: Array<ViralClipSuggestion & { rawScore: number }> = [];

  for (let i = 0; i < active.length; i++) {
    const startSec = Math.max(0, active[i].start - 0.15);
    let j = i;
    while (j + 1 < active.length && active[j + 1].end - startSec <= targetLen) {
      j++;
    }
    const endSec = Math.min(totalDurationSec, active[j].end + 0.25);
    const dur = endSec - startSec;
    if (dur < minLen || dur > maxLen + 8) continue;

    const slice = active.slice(i, j + 1);
    const metrics = scoreWindow(slice);
    const reasonFa = metrics.hasHookWord
      ? 'قلاب قوی و کلمات کلیدی جذاب برای ریلز'
      : metrics.hasQuestion
        ? 'شروع پرسشی و درگیرکننده مخاطب'
        : 'ریتم گفتاری پرانرژی و پیوسته';
    const reasonEn = metrics.hasHookWord
      ? 'Strong hook keywords ideal for Reels/Shorts'
      : metrics.hasQuestion
        ? 'Engaging question hook that retains viewers'
        : 'Energetic, high-density spoken segment';

    candidates.push({
      id: `clip_${i}`,
      startSec: Number(startSec.toFixed(1)),
      endSec: Number(endSec.toFixed(1)),
      durationSec: Math.round(dur),
      hookTitle: makeHookTitle(slice),
      score: metrics.score,
      reasonFa,
      reasonEn,
      rawScore: metrics.score + (i === 0 ? 3 : 0),
    });
  }

  // Pick top non-overlapping clips (max 5)
  candidates.sort((a, b) => b.rawScore - a.rawScore);
  const picked: ViralClipSuggestion[] = [];
  for (const cand of candidates) {
    const overlaps = picked.some(
      (p) => Math.min(p.endSec, cand.endSec) - Math.max(p.startSec, cand.startSec) > 8
    );
    if (!overlaps) {
      picked.push({
        id: cand.id,
        startSec: cand.startSec,
        endSec: cand.endSec,
        durationSec: cand.durationSec,
        hookTitle: cand.hookTitle,
        score: cand.score,
        reasonFa: cand.reasonFa,
        reasonEn: cand.reasonEn,
      });
    }
    if (picked.length >= 5) break;
  }

  return picked.sort((a, b) => a.startSec - b.startSec);
}

/**
 * Generates clean YouTube-ready timestamp chapters (`00:00 ...`) from cues offline.
 */
export function generateYoutubeChaptersOffline(cues: SubtitleCue[], durationSec: number): VideoChapter[] {
  const active = cues.filter((c) => !c.hidden && c.text.trim());
  if (!active.length) return [];

  const desiredCount = durationSec < 60 ? 3 : durationSec < 240 ? 5 : Math.min(10, Math.max(5, Math.round(durationSec / 60)));
  const step = Math.max(10, durationSec / desiredCount);
  const chapters: VideoChapter[] = [];

  for (let k = 0; k < desiredCount; k++) {
    const targetT = k === 0 ? 0 : k * step;
    const cue =
      k === 0
        ? active[0]
        : active.find((c) => c.start >= targetT - 2) || active[Math.min(active.length - 1, Math.floor((k / desiredCount) * active.length))];
    if (!cue) continue;
    const t = k === 0 ? 0 : Math.floor(cue.start);
    if (chapters.some((ch) => Math.abs(ch.timeSec - t) < 6)) continue;
    const raw = cue.text.replace(/\s+/g, ' ').trim();
    const words = raw.split(' ').slice(0, 7).join(' ');
    const label = words.length > 44 ? words.slice(0, 44).trim() + '…' : words;
    chapters.push({
      timeSec: t,
      label: label || `بخش ${k + 1}`,
      formattedTime: formatShortTime(t),
    });
  }

  return chapters;
}

export function formatYoutubeChaptersText(chapters: VideoChapter[]): string {
  return chapters.map((c) => `${c.formattedTime} ${c.label}`).join('\n');
}
