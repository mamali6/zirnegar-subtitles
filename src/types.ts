export interface TranscriptWord {
  text: string;
  start: number;
  end: number;
  join?: boolean;
}

export interface SubtitleCue {
  id: number;
  start: number;
  end: number;
  text: string;
  /** Optional second line (e.g. original language in bilingual mode) */
  secondaryText?: string;
  /** Optional word timings for Reels/Karaoke word-by-word highlight */
  words?: TranscriptWord[];
  /** Optional speaker tag for multi-speaker color & dialog styling */
  speaker?: '1' | '2' | '3';
  /** Optional per-cue color override */
  customColor?: string;
  /** Optional per-cue vertical override (e.g. move to top to avoid lower-third text) */
  customYPos?: 'top' | 'bottom';
}

export const SPEAKER_COLORS: Record<'1' | '2' | '3', { label: string; color: string }> = {
  '1': { label: 'گوینده ۱', color: '#ffffff' },
  '2': { label: 'گوینده ۲', color: '#38bdf8' },
  '3': { label: 'گوینده ۳', color: '#4ade80' },
};

export interface ModelSpec {
  file: string;
  name: string;
  nameFa: string;
  langs: string[];
  mb: number;
  featured?: boolean;
}

export interface DownloadProgress {
  file: string;
  modelName: string;
  loaded: number;
  total: number;
  phase: 'downloading' | 'loading';
}

export type StylePresetId = 'cinema' | 'box' | 'reels' | 'karaoke' | 'bilingual' | 'minimal';
export type SubtitleDisplayMode = 'full' | 'chunks' | 'word-by-word' | 'progressive' | 'karaoke' | 'scroll-lines';
export type SubtitleAnimation = 'none' | 'fade' | 'pop' | 'slide';
export type AspectRatioMode = 'original' | '9:16' | '1:1' | '16:9';
export type FontFamilyChoice = string;
export type BilingualOrder = 'translated-top' | 'original-top';

export const BUILTIN_FONTS: Array<{ family: string; label: string }> = [
  { family: 'Vazirmatn', label: 'وزیرمتن (استاندارد و خوانا)' },
  { family: 'Lalezar', label: 'لاله‌زار (تیتر درشت — ریلز/شورتس)' },
  { family: 'Sahel', label: 'ساحل (مدرن و نرم)' },
  { family: 'BalooBhaijaan2', label: 'بالو (گرد و پرانرژی)' },
  { family: 'NotoNaskhArabic', label: 'نسخ (کلاسیک سینمایی)' },
  { family: 'system-ui', label: 'فونت سیستم' },
  { family: 'Georgia', label: 'سریف انگلیسی (Georgia)' },
  { family: 'monospace', label: 'تایپ‌رایتر (Monospace)' },
];

export const DISPLAY_MODE_OPTIONS: Array<{ id: SubtitleDisplayMode; label: string; shortLabel: string; desc: string }> = [
  { id: 'full', label: 'جمله کامل (کلاسیک)', shortLabel: 'کامل', desc: 'نمایش کل جمله زیرنویس به صورت یکجا' },
  { id: 'chunks', label: 'تکه‌تکه (۲ تا ۴ کلمه‌ای)', shortLabel: 'تکه‌تکه', desc: 'نمایش پیاپی تکه‌های کوتاه ۲ تا ۴ کلمه‌ای (عالی برای ریلز و شورتس)' },
  { id: 'word-by-word', label: 'تک‌کلمه‌ای (پاپ سریع)', shortLabel: 'تک‌کلمه', desc: 'هر کلمه به‌تنهایی و همگام با گوینده نمایش داده می‌شود' },
  { id: 'progressive', label: 'تایپی / انباشتی', shortLabel: 'تایپی', desc: 'کلمات یکی‌یکی ظاهر می‌شوند و تا پایان جمله روی صفحه می‌مانند' },
  { id: 'karaoke', label: 'کارائوکه (هایلایت کلمه)', shortLabel: 'کارائوکه', desc: 'جمله کامل نمایش داده می‌شود و کلمه فعال رنگی می‌شود' },
  { id: 'scroll-lines', label: 'دولاین لیریکس (خط بعدی)', shortLabel: 'لیریکس', desc: 'خط فعلی پررنگ و پیش‌نمایش محو خط بعدی زیر آن' },
];

export interface SubtitleStyleConfig {
  preset: StylePresetId;
  displayMode: SubtitleDisplayMode;
  chunkWordCount: number; // 2, 3, or 4 words per chunk in 'chunks' mode
  animation: SubtitleAnimation;
  fontFamily: FontFamilyChoice;
  fontSizePct: number; // 2.5 to 8.0 (% of min(w,h))
  fontWeight: 500 | 700 | 800;
  textColor: string;
  secondaryColor: string;
  highlightColor: string; // Active karaoke word color
  outlineColor: string;
  outlineWidth: number; // 0 to 10
  shadowBlur: number; // 0 to 20
  boxEnabled: boolean;
  boxColor: string;
  boxOpacity: number; // 0 to 1
  boxRadius: number; // 0 to 32
  yPositionPct: number; // 5 (bottom) to 85 (top) — distance from bottom %
  maxWidthPct: number; // 55 to 96
  bilingualOrder: BilingualOrder;
  karaokeHighlight: boolean;
  watermarkText: string;
  watermarkOpacity: number; // 0.15 to 1
  watermarkPosition: 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left';
}

export interface SubtitleProject {
  id: string;
  title: string;
  fileName?: string;
  mediaMime?: string;
  isVideo: boolean;
  durationSec: number;
  language: string;
  translatedLang?: string;
  bilingualMode?: boolean;
  cues: SubtitleCue[];
  originalCues?: SubtitleCue[];
  words?: TranscriptWord[];
  style: SubtitleStyleConfig;
  createdAt: number;
  updatedAt: number;
}

export const DEFAULT_STYLE_CONFIG: SubtitleStyleConfig = {
  preset: 'box',
  displayMode: 'full',
  chunkWordCount: 3,
  animation: 'fade',
  fontFamily: 'Vazirmatn',
  fontSizePct: 4.5,
  fontWeight: 700,
  textColor: '#ffffff',
  secondaryColor: '#fde047',
  highlightColor: '#fbbf24',
  outlineColor: '#000000',
  outlineWidth: 4,
  shadowBlur: 8,
  boxEnabled: true,
  boxColor: '#090d18',
  boxOpacity: 0.78,
  boxRadius: 14,
  yPositionPct: 8,
  maxWidthPct: 88,
  bilingualOrder: 'translated-top',
  karaokeHighlight: false,
  watermarkText: '',
  watermarkOpacity: 0.65,
  watermarkPosition: 'top-left',
};

export const STYLE_PRESETS: Record<StylePresetId, { label: string; desc: string; patch: Partial<SubtitleStyleConfig> }> = {
  box: {
    label: 'کادردار (نتفلیکس)',
    desc: 'پس‌زمینه تیره نیمه‌شفاف و خوانایی عالی روی همه ویدیوها',
    patch: {
      preset: 'box',
      fontSizePct: 4.4,
      fontWeight: 700,
      textColor: '#ffffff',
      secondaryColor: '#cbd5e1',
      outlineWidth: 0,
      shadowBlur: 0,
      boxEnabled: true,
      boxColor: '#090d18',
      boxOpacity: 0.8,
      boxRadius: 14,
      yPositionPct: 8,
      karaokeHighlight: false,
    },
  },
  cinema: {
    label: 'سینمایی کلاسیک',
    desc: 'متن زرد یا سفید با حاشیه مشکی پررنگ بدون کادر',
    patch: {
      preset: 'cinema',
      fontSizePct: 4.8,
      fontWeight: 700,
      textColor: '#fde047',
      secondaryColor: '#ffffff',
      outlineColor: '#000000',
      outlineWidth: 6,
      shadowBlur: 12,
      boxEnabled: false,
      yPositionPct: 8,
      karaokeHighlight: false,
    },
  },
  reels: {
    label: 'ریلز / شورتس (پاپ)',
    desc: 'بزرگ، کپسولی و پرانرژی برای اینستاگرام و یوتیوب شورتس',
    patch: {
      preset: 'reels',
      displayMode: 'chunks',
      chunkWordCount: 3,
      animation: 'pop',
      fontSizePct: 5.8,
      fontWeight: 800,
      textColor: '#ffffff',
      secondaryColor: '#fde047',
      highlightColor: '#fde047',
      outlineColor: '#0f172a',
      outlineWidth: 5,
      shadowBlur: 10,
      boxEnabled: true,
      boxColor: '#4f46e5',
      boxOpacity: 0.92,
      boxRadius: 18,
      yPositionPct: 18,
      karaokeHighlight: false,
    },
  },
  karaoke: {
    label: 'کارائوکه (کلمه‌به‌کلمه)',
    desc: 'هایلایت زندهٔ کلمه‌ای که هم‌اکنون در حال بیان است',
    patch: {
      preset: 'karaoke',
      displayMode: 'karaoke',
      animation: 'none',
      fontSizePct: 6.0,
      fontWeight: 800,
      textColor: '#ffffff',
      highlightColor: '#fbbf24',
      outlineColor: '#000000',
      outlineWidth: 7,
      shadowBlur: 14,
      boxEnabled: false,
      yPositionPct: 20,
      karaokeHighlight: true,
    },
  },
  bilingual: {
    label: 'دوزبانه آموزشی',
    desc: 'خط اول فارسی سفید خوانا + خط دوم زبان اصلی زرد طلایی',
    patch: {
      preset: 'bilingual',
      fontSizePct: 4.2,
      fontWeight: 700,
      textColor: '#ffffff',
      secondaryColor: '#fcd34d',
      outlineColor: '#000000',
      outlineWidth: 3,
      shadowBlur: 6,
      boxEnabled: true,
      boxColor: '#020617',
      boxOpacity: 0.84,
      boxRadius: 14,
      yPositionPct: 7,
      bilingualOrder: 'translated-top',
      karaokeHighlight: false,
    },
  },
  minimal: {
    label: 'مینیمال مدرن',
    desc: 'سفید خالص با سایه ملایم و ظاهر تمیز مستندی',
    patch: {
      preset: 'minimal',
      fontSizePct: 4.1,
      fontWeight: 500,
      textColor: '#f8fafc',
      secondaryColor: '#e2e8f0',
      outlineColor: '#000000',
      outlineWidth: 2,
      shadowBlur: 14,
      boxEnabled: false,
      yPositionPct: 8,
      karaokeHighlight: false,
    },
  },
};
