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
  /** Capzy-style per-cue hide toggle (keeps cue in SRT, hides in video) */
  hidden?: boolean;
  /** Descript-style cut toggle (removes this cue's video & audio segment on export) */
  cutFromVideo?: boolean;
  /** Capzy-style smart or manual emoji badge rendered with this cue */
  emoji?: string;
  /** Capzy-style emphasized / starred keyword inside this cue */
  highlightWord?: string;
  /** Optional per-cue rich text toggles */
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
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

export type StylePresetId =
  | 'viral-pill'
  | 'viral-yellow-pop'
  | 'dynamic-spotlight'
  | 'typewriter-cursor'
  | 'glass-frost'
  | 'glass-indigo'
  | 'glass-dark'
  | 'neon-aura'
  | 'gradient-pill'
  | 'gold-label'
  | 'notebook-paper'
  | 'whatsapp-notif'
  | 'iphone-notes'
  | 'sticky-tape'
  | 'sticky-pins'
  | 'quote-bubble-yellow'
  | 'quote-bubble-teal'
  | 'viral-duo'
  | 'box'
  | 'cinema'
  | 'reels'
  | 'karaoke'
  | 'bilingual'
  | 'minimal';

export type PresetCategory = 'all' | 'popular' | 'dynamic' | 'glass' | 'frames' | 'labels';

export type SubtitleTextAlign = 'right' | 'center' | 'left';

export interface ColorPaletteSwatch {
  id: string;
  labelFa: string;
  labelEn: string;
  textColor: string;
  highlightColor: string;
  outlineColor: string;
}

export const COLOR_PALETTE_SWATCHES: ColorPaletteSwatch[] = [
  { id: 'classic-gold', labelFa: 'سفید و زرد', labelEn: 'White & Gold', textColor: '#ffffff', highlightColor: '#facc15', outlineColor: '#000000' },
  { id: 'viral-purple', labelFa: 'سفید و بنفش', labelEn: 'Viral Purple', textColor: '#ffffff', highlightColor: '#7c3aed', outlineColor: '#000000' },
  { id: 'neon-mint', labelFa: 'نعنایی نئون', labelEn: 'Neon Mint', textColor: '#ffffff', highlightColor: '#22c55e', outlineColor: '#052e16' },
  { id: 'hot-pink', labelFa: 'صورتی ریلز', labelEn: 'Hot Pink', textColor: '#ffffff', highlightColor: '#ec4899', outlineColor: '#1f0714' },
  { id: 'sky-cyan', labelFa: 'آبی فیروزه‌ای', labelEn: 'Sky Cyan', textColor: '#ffffff', highlightColor: '#38bdf8', outlineColor: '#0c1929' },
  { id: 'fire-orange', labelFa: 'نارنجی آتشین', labelEn: 'Fire Orange', textColor: '#fef08a', highlightColor: '#f97316', outlineColor: '#1c0a00' },
  { id: 'crimson-red', labelFa: 'قرمز هشدار', labelEn: 'Crimson Pop', textColor: '#ffffff', highlightColor: '#ef4444', outlineColor: '#180404' },
  { id: 'ink-paper', labelFa: 'مشکی کلاسیک', labelEn: 'Ink Dark', textColor: '#0f172a', highlightColor: '#2563eb', outlineColor: '#ffffff' },
];

export type VideoColorFilterId =
  | 'none'
  | 'vivid'
  | 'warm-cinema'
  | 'moody'
  | 'teal-orange'
  | 'bright-clean'
  | 'vintage'
  | 'bw-film';

export const VIDEO_COLOR_FILTERS: Array<{
  id: VideoColorFilterId;
  labelFa: string;
  labelEn: string;
  css: string;
}> = [
  { id: 'none', labelFa: 'اصلی', labelEn: 'Original', css: '' },
  { id: 'vivid', labelFa: 'پرانرژی ریلز', labelEn: 'Vivid Reels', css: 'contrast(1.12) saturate(1.26) brightness(1.03)' },
  { id: 'warm-cinema', labelFa: 'سینمایی گرم', labelEn: 'Warm Cinema', css: 'contrast(1.1) saturate(1.14) sepia(0.18) brightness(0.98)' },
  { id: 'moody', labelFa: 'تیره و مرموز', labelEn: 'Moody Dark', css: 'contrast(1.22) saturate(0.86) brightness(0.88)' },
  { id: 'teal-orange', labelFa: 'فیلمی مدرن', labelEn: 'Modern Film', css: 'contrast(1.16) saturate(1.18) hue-rotate(-6deg)' },
  { id: 'bright-clean', labelFa: 'روشن و تمیز', labelEn: 'Bright Clean', css: 'brightness(1.1) contrast(1.04) saturate(1.08)' },
  { id: 'vintage', labelFa: 'کلاسیک وینتیج', labelEn: 'Vintage', css: 'sepia(0.35) contrast(1.06) brightness(0.96) saturate(0.9)' },
  { id: 'bw-film', labelFa: 'سیاه‌وسفید هنری', labelEn: 'B&W Film', css: 'grayscale(1) contrast(1.24) brightness(1.02)' },
];

export type SubtitleDisplayMode = 'full' | 'chunks' | 'word-by-word' | 'progressive' | 'karaoke' | 'scroll-lines';
export type SubtitleAnimation = 'none' | 'fade' | 'pop' | 'slide';
export type AspectRatioMode = 'original' | '9:16' | '1:1' | '16:9';
export type CanvasFitMode = 'fit-blur' | 'fill-crop';
export type FontFamilyChoice = string;
export type BilingualOrder = 'translated-top' | 'original-top';
export type TopLabelStyle = 'glass' | 'dark' | 'gradient' | 'gold' | 'neon';
export type CaptionSfxChoice = 'none' | 'pop' | 'click' | 'bubble' | 'type' | 'swoosh' | 'chime';

export const BUILTIN_FONTS: Array<{ family: string; label: string }> = [
  { family: 'Vazirmatn', label: 'وزیرمتن (استاندارد و خوانا)' },
  { family: 'Lalezar', label: 'لاله‌زار (تیتر درشت — ریلز/شورتس)' },
  { family: 'Sahel', label: 'ساحل (مدرن و نرم)' },
  { family: 'BalooBhaijaan2', label: 'بالو (گرد و پرانرژی)' },
  { family: 'Kufam', label: 'کوفام (مدرن هندسی)' },
  { family: 'Amiri', label: 'امیری (نستعلیق/ادبی کلاسیک)' },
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
  { id: 'karaoke', label: 'کارائوکه (هایلایت کلمه)', shortLabel: 'کارائوکه', desc: 'جمله کامل نمایش داده می‌شود و کلمه فعال رنگی یا کپسولی می‌شود' },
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
  highlightColor: string; // Active word pill/glow/karaoke color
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
  /** Optional Captiono-style pinned header label at the top of the video */
  topLabelText?: string;
  topLabelStyle?: TopLabelStyle;
  /** Typography fine-tuning (Captiono Line Height, Letter Spacing, Opacity) */
  lineHeightScale?: number; // 1.15 to 1.9 (default 1.42)
  letterSpacingPx?: number; // 0 to 8 (default 0)
  textOpacity?: number; // 0.3 to 1 (default 1)
  /** Captiono Magic Split: separate bold Hook preset for the first N seconds */
  hookEndSec?: number; // 0 = disabled
  hookPreset?: StylePresetId;
  /** Captiono SFX & AI Voice Denoise */
  captionSfx?: CaptionSfxChoice;
  sfxVolume?: number; // 0.1 to 0.8
  voiceDenoise?: boolean;
  /** Capzy-style Text Align, Horizontal Drag Offset, Rotation & Rich Text Toggles */
  textAlign?: SubtitleTextAlign;
  xOffsetPct?: number; // -35 to +35 (0 = centered)
  rotationDeg?: number; // -15 to +15
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  /** Optional custom sender name for WhatsApp Notification frame */
  notifSender?: string;
  /** PNG / Image Brand Logo Watermark */
  logoDataUrl?: string;
  logoPosition?: 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left';
  logoSizePct?: number; // 6 to 24 (default 12)
  logoOpacity?: number; // 0.2 to 1 (default 0.9)
  /** Video Progress Bar Overlay */
  progressBarEnabled?: boolean;
  progressBarPosition?: 'top' | 'bottom';
  progressBarColor?: string;
  progressBarHeightPx?: number; // 4 to 16 (default 7)
  /** Dynamic Auto Punch-in Zoom on hook & emphasis cues */
  autoZoomEnabled?: boolean;
  autoZoomIntensity?: number; // 1.04 to 1.16 (default 1.09)
  /** Audiogram background theme for audio-only podcast projects */
  audiogramTheme?: 'indigo' | 'sunset' | 'emerald' | 'rose' | 'obsidian';
  audiogramBgDataUrl?: string;
  /** Video Color Grading Filters (live preview + MP4 hardsub) */
  colorFilter?: VideoColorFilterId;
  filterBrightness?: number; // 0.75 to 1.3 (default 1)
  filterContrast?: number; // 0.75 to 1.35 (default 1)
  filterSaturation?: number; // 0 to 1.6 (default 1)
  /** Animated Branded Outro CTA End-Card */
  outroEnabled?: boolean;
  outroDurationSec?: number; // 2 to 4 (default 2.5)
  outroTitle?: string;
  outroSubtitle?: string;
  /** Blur / Cover Mask over existing burned-in subtitles (for translating foreign Reels) */
  blurMaskEnabled?: boolean;
  blurMaskYPct?: number; // 2 to 82 (distance from bottom %)
  blurMaskHeightPct?: number; // 6 to 34 (% of video height)
  blurMaskStrength?: number; // 6 to 30 px
  blurMaskMode?: 'blur' | 'dark-blur' | 'solid';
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
  preset: 'viral-pill',
  displayMode: 'karaoke',
  chunkWordCount: 3,
  animation: 'pop',
  fontFamily: 'Vazirmatn',
  fontSizePct: 5.0,
  fontWeight: 800,
  textColor: '#ffffff',
  secondaryColor: '#fde047',
  highlightColor: '#7c3aed',
  outlineColor: '#000000',
  outlineWidth: 3,
  shadowBlur: 12,
  boxEnabled: false,
  boxColor: '#090d18',
  boxOpacity: 0.78,
  boxRadius: 14,
  yPositionPct: 15,
  maxWidthPct: 88,
  bilingualOrder: 'translated-top',
  karaokeHighlight: true,
  watermarkText: '',
  watermarkOpacity: 0.65,
  watermarkPosition: 'top-left',
  topLabelText: '',
  topLabelStyle: 'glass',
};

export interface StylePresetMeta {
  label: string;
  category: Exclude<PresetCategory, 'all'>;
  badge?: string;
  desc: string;
  patch: Partial<SubtitleStyleConfig>;
}

export const STYLE_PRESETS: Record<StylePresetId, StylePresetMeta> = {
  'viral-pill': {
    label: 'وایرال کپسول فعال',
    category: 'popular',
    badge: 'محبوب',
    desc: 'متن سفید تمیز + کپسول رنگی بنفش پشت کلمه‌ای که همین الان گفته می‌شود',
    patch: {
      preset: 'viral-pill',
      displayMode: 'karaoke',
      animation: 'pop',
      fontSizePct: 5.1,
      fontWeight: 800,
      textColor: '#ffffff',
      highlightColor: '#7c3aed',
      outlineColor: '#000000',
      outlineWidth: 2,
      shadowBlur: 14,
      boxEnabled: false,
      boxRadius: 12,
      yPositionPct: 15,
      karaokeHighlight: true,
    },
  },
  'viral-yellow-pop': {
    label: 'پاپ زرد درخشان',
    category: 'dynamic',
    badge: 'جدید',
    desc: 'کلمات همگام با صدا به زرد نئونی درخشان روشن می‌شوند و بقیه کمرنگ می‌مانند',
    patch: {
      preset: 'viral-yellow-pop',
      displayMode: 'karaoke',
      animation: 'pop',
      fontSizePct: 5.4,
      fontWeight: 800,
      textColor: '#ffffff',
      highlightColor: '#facc15',
      outlineColor: '#000000',
      outlineWidth: 3,
      shadowBlur: 18,
      boxEnabled: false,
      yPositionPct: 16,
      karaokeHighlight: true,
    },
  },
  'glass-frost': {
    label: 'شیشه‌ای مات (Glass)',
    category: 'glass',
    badge: 'جدید',
    desc: 'کپسول شیشه‌ای مات با تار کردن تصویر پشت متن و حاشیه نورانی (سبک اپل/کپشنو)',
    patch: {
      preset: 'glass-frost',
      displayMode: 'chunks',
      chunkWordCount: 3,
      animation: 'fade',
      fontSizePct: 4.8,
      fontWeight: 700,
      textColor: '#ffffff',
      outlineWidth: 0,
      shadowBlur: 6,
      boxEnabled: true,
      boxColor: '#ffffff',
      boxOpacity: 0.22,
      boxRadius: 24,
      yPositionPct: 15,
      karaokeHighlight: false,
    },
  },
  'glass-indigo': {
    label: 'شیشه‌ای آبی نورانی',
    category: 'glass',
    badge: 'جدید',
    desc: 'شیشه مات سرمه‌ای با خط دور آبی درخشان و کنتراست عالی',
    patch: {
      preset: 'glass-indigo',
      displayMode: 'chunks',
      chunkWordCount: 3,
      animation: 'fade',
      fontSizePct: 4.8,
      fontWeight: 700,
      textColor: '#ffffff',
      highlightColor: '#60a5fa',
      outlineWidth: 0,
      shadowBlur: 8,
      boxEnabled: true,
      boxColor: '#1e3a8a',
      boxOpacity: 0.52,
      boxRadius: 22,
      yPositionPct: 15,
      karaokeHighlight: false,
    },
  },
  'glass-dark': {
    label: 'شیشه‌ای دودی تیره',
    category: 'glass',
    badge: 'جدید',
    desc: 'شیشه مات مشکی با حاشیه نقره‌ای ظریف — خوانا روی هر پس‌زمینه‌ای',
    patch: {
      preset: 'glass-dark',
      displayMode: 'chunks',
      chunkWordCount: 3,
      animation: 'fade',
      fontSizePct: 4.8,
      fontWeight: 700,
      textColor: '#ffffff',
      outlineWidth: 0,
      shadowBlur: 6,
      boxEnabled: true,
      boxColor: '#0f172a',
      boxOpacity: 0.65,
      boxRadius: 22,
      yPositionPct: 15,
      karaokeHighlight: false,
    },
  },
  'dynamic-spotlight': {
    label: 'نورافکن پویا (Dynamic)',
    category: 'dynamic',
    badge: 'پویا',
    desc: 'کلمات بعدی محو هستند و هر کلمه موقع ادا شدن با بزرگ‌نمایی روشن می‌شود',
    patch: {
      preset: 'dynamic-spotlight',
      displayMode: 'karaoke',
      animation: 'fade',
      fontSizePct: 5.2,
      fontWeight: 800,
      textColor: '#ffffff',
      highlightColor: '#ffffff',
      outlineColor: '#000000',
      outlineWidth: 2,
      shadowBlur: 14,
      boxEnabled: false,
      yPositionPct: 16,
      karaokeHighlight: true,
    },
  },
  'typewriter-cursor': {
    label: 'تایپی با خط‌کش رنگی',
    category: 'dynamic',
    desc: 'کلمات مثل تایپ زنده با خط‌کش قرمز/صورتی چشمک‌زن ظاهر می‌شوند',
    patch: {
      preset: 'typewriter-cursor',
      displayMode: 'progressive',
      animation: 'none',
      fontSizePct: 4.8,
      fontWeight: 700,
      textColor: '#ffffff',
      highlightColor: '#f43f5e',
      outlineColor: '#000000',
      outlineWidth: 2,
      shadowBlur: 10,
      boxEnabled: false,
      yPositionPct: 16,
      karaokeHighlight: false,
    },
  },
  'viral-duo': {
    label: 'وایرال کادر تیره + طلایی',
    category: 'popular',
    desc: 'کادر تیره نرم با برجسته‌سازی طلایی کلمه فعال روی هر خط',
    patch: {
      preset: 'viral-duo',
      displayMode: 'karaoke',
      animation: 'pop',
      fontSizePct: 4.7,
      fontWeight: 800,
      textColor: '#ffffff',
      highlightColor: '#fde047',
      outlineWidth: 0,
      shadowBlur: 4,
      boxEnabled: true,
      boxColor: '#090d18',
      boxOpacity: 0.78,
      boxRadius: 14,
      yPositionPct: 14,
      karaokeHighlight: true,
    },
  },
  'neon-aura': {
    label: 'هاله نئون (Neon Aura)',
    category: 'labels',
    badge: 'خاص',
    desc: 'متن درخشان با هاله نور نئونی قوی (قابل تغییر رنگ از رنگ کلمه فعال)',
    patch: {
      preset: 'neon-aura',
      displayMode: 'chunks',
      chunkWordCount: 3,
      animation: 'pop',
      fontSizePct: 5.3,
      fontWeight: 800,
      textColor: '#ffffff',
      highlightColor: '#4ade80',
      outlineColor: '#166534',
      outlineWidth: 2,
      shadowBlur: 20,
      boxEnabled: false,
      yPositionPct: 16,
      karaokeHighlight: false,
    },
  },
  'gradient-pill': {
    label: 'کپسول گرادیان رنگی',
    category: 'labels',
    desc: 'کادر گرادیان شاد صورتی-بنفش-آبی با متن سفید پررنگ',
    patch: {
      preset: 'gradient-pill',
      displayMode: 'chunks',
      chunkWordCount: 3,
      animation: 'pop',
      fontSizePct: 4.8,
      fontWeight: 800,
      textColor: '#ffffff',
      highlightColor: '#ec4899',
      outlineWidth: 0,
      shadowBlur: 6,
      boxEnabled: true,
      boxColor: '#6366f1',
      boxOpacity: 0.95,
      boxRadius: 18,
      yPositionPct: 15,
      karaokeHighlight: false,
    },
  },
  'gold-label': {
    label: 'برچسب طلایی لوکس',
    category: 'labels',
    desc: 'کادر مشکی مات با حاشیه فلزی طلایی و متن درخشان لوکس',
    patch: {
      preset: 'gold-label',
      displayMode: 'chunks',
      chunkWordCount: 3,
      animation: 'fade',
      fontSizePct: 4.7,
      fontWeight: 800,
      textColor: '#fef3c7',
      highlightColor: '#f59e0b',
      outlineWidth: 0,
      shadowBlur: 8,
      boxEnabled: true,
      boxColor: '#0c0a09',
      boxOpacity: 0.88,
      boxRadius: 14,
      yPositionPct: 15,
      karaokeHighlight: false,
    },
  },
  'notebook-paper': {
    label: 'برگه دفترچه سیمی',
    category: 'labels',
    badge: 'خلاقانه',
    desc: 'کارت سفید دفترچه‌ای با فنر سیمی بالا — فوق‌العاده برای ریلز آموزشی و داستان‌گویی',
    patch: {
      preset: 'notebook-paper',
      displayMode: 'chunks',
      chunkWordCount: 4,
      animation: 'pop',
      fontSizePct: 4.5,
      fontWeight: 700,
      textColor: '#0f172a',
      outlineWidth: 0,
      shadowBlur: 0,
      boxEnabled: true,
      boxColor: '#ffffff',
      boxOpacity: 0.98,
      boxRadius: 12,
      yPositionPct: 14,
      karaokeHighlight: false,
    },
  },
  box: {
    label: 'کادردار (نتفلیکس)',
    category: 'popular',
    desc: 'پس‌زمینه تیره نیمه‌شفاف و خوانایی کلاسیک روی همه ویدیوها',
    patch: {
      preset: 'box',
      displayMode: 'full',
      animation: 'fade',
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
    category: 'popular',
    desc: 'متن زرد فیلمی با حاشیه مشکی پررنگ بدون کادر',
    patch: {
      preset: 'cinema',
      displayMode: 'full',
      animation: 'none',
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
    label: 'ریلز کپسولی آبی',
    category: 'popular',
    desc: 'کپسول آبی پرانرژی پشت هر خط برای ریلز و شورتس',
    patch: {
      preset: 'reels',
      displayMode: 'chunks',
      chunkWordCount: 3,
      animation: 'pop',
      fontSizePct: 5.4,
      fontWeight: 800,
      textColor: '#ffffff',
      secondaryColor: '#fde047',
      highlightColor: '#fde047',
      outlineColor: '#0f172a',
      outlineWidth: 3,
      shadowBlur: 8,
      boxEnabled: true,
      boxColor: '#2563eb',
      boxOpacity: 0.92,
      boxRadius: 16,
      yPositionPct: 16,
      karaokeHighlight: false,
    },
  },
  karaoke: {
    label: 'کارائوکه کلاسیک',
    category: 'dynamic',
    desc: 'هایلایت رنگی کلمه فعال با دورخط مشکی پررنگ',
    patch: {
      preset: 'karaoke',
      displayMode: 'karaoke',
      animation: 'none',
      fontSizePct: 5.6,
      fontWeight: 800,
      textColor: '#ffffff',
      highlightColor: '#fbbf24',
      outlineColor: '#000000',
      outlineWidth: 6,
      shadowBlur: 14,
      boxEnabled: false,
      yPositionPct: 18,
      karaokeHighlight: true,
    },
  },
  bilingual: {
    label: 'دوزبانه آموزشی',
    category: 'popular',
    desc: 'خط اول فارسی سفید خوانا + خط دوم زبان اصلی زرد طلایی',
    patch: {
      preset: 'bilingual',
      displayMode: 'full',
      animation: 'fade',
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
    label: 'مینیمال مستندی',
    category: 'popular',
    desc: 'سفید خالص با سایه ملایم و ظاهر تمیز مستندی',
    patch: {
      preset: 'minimal',
      displayMode: 'full',
      animation: 'fade',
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
  // ── Capzy-Inspired Creative Vector Frame Cards ──
  'whatsapp-notif': {
    label: 'نوتیفیکیشن واتساپ',
    category: 'frames',
    badge: 'جدید',
    desc: 'کارت پیام واتساپ با آواتار، نام فرستنده و زمان الآن — عالی برای ریلز داستانی',
    patch: {
      preset: 'whatsapp-notif',
      displayMode: 'full',
      animation: 'slide',
      fontSizePct: 4.2,
      fontWeight: 700,
      textColor: '#111827',
      highlightColor: '#16a34a',
      outlineWidth: 0,
      shadowBlur: 0,
      boxEnabled: true,
      boxColor: '#f3f4f6',
      boxOpacity: 0.96,
      boxRadius: 24,
      yPositionPct: 16,
      karaokeHighlight: false,
    },
  },
  'iphone-notes': {
    label: 'یادداشت آیفون (Notes)',
    category: 'frames',
    badge: 'جدید',
    desc: 'کارت یادداشت آیفون با هدر طلایی All iCloud و ظاهر تمیز مینیمال',
    patch: {
      preset: 'iphone-notes',
      displayMode: 'full',
      animation: 'fade',
      fontSizePct: 4.3,
      fontWeight: 700,
      textColor: '#18181b',
      highlightColor: '#ca8a04',
      outlineWidth: 0,
      shadowBlur: 0,
      boxEnabled: true,
      boxColor: '#ffffff',
      boxOpacity: 0.97,
      boxRadius: 18,
      yPositionPct: 16,
      karaokeHighlight: false,
    },
  },
  'sticky-tape': {
    label: 'برگه یادداشت چسبی',
    category: 'frames',
    badge: 'جدید',
    desc: 'کاغذ کرم با نوار چسب رنگی بالا و گوشه تاشده — محبوب آموزش و نکات کوتاه',
    patch: {
      preset: 'sticky-tape',
      displayMode: 'full',
      animation: 'pop',
      fontSizePct: 4.4,
      fontWeight: 800,
      textColor: '#1e1b18',
      highlightColor: '#b95858',
      outlineWidth: 0,
      shadowBlur: 0,
      boxEnabled: true,
      boxColor: '#faf6f0',
      boxOpacity: 0.98,
      boxRadius: 8,
      yPositionPct: 17,
      karaokeHighlight: false,
    },
  },
  'sticky-pins': {
    label: 'برگه پونزی پاره‌شده',
    category: 'frames',
    badge: 'جدید',
    desc: 'یادداشت سفید پونزشده با لبه پاره‌شده فانتزی در پایین',
    patch: {
      preset: 'sticky-pins',
      displayMode: 'full',
      animation: 'pop',
      fontSizePct: 4.4,
      fontWeight: 800,
      textColor: '#0f172a',
      highlightColor: '#f59e0b',
      outlineWidth: 0,
      shadowBlur: 0,
      boxEnabled: true,
      boxColor: '#ffffff',
      boxOpacity: 0.98,
      boxRadius: 6,
      yPositionPct: 17,
      karaokeHighlight: false,
    },
  },
  'quote-bubble-yellow': {
    label: 'حباب نقل‌قول زرد',
    category: 'frames',
    badge: 'جدید',
    desc: 'حباب مکالمه زرد درخشان با گیومه‌های بزرگ و فلش پایین',
    patch: {
      preset: 'quote-bubble-yellow',
      displayMode: 'chunks',
      chunkWordCount: 4,
      animation: 'pop',
      fontSizePct: 4.5,
      fontWeight: 800,
      textColor: '#111827',
      highlightColor: '#facc15',
      outlineWidth: 0,
      shadowBlur: 0,
      boxEnabled: true,
      boxColor: '#facc15',
      boxOpacity: 0.98,
      boxRadius: 18,
      yPositionPct: 17,
      karaokeHighlight: false,
    },
  },
  'quote-bubble-teal': {
    label: 'حباب مکالمه فیروزه‌ای',
    category: 'frames',
    badge: 'جدید',
    desc: 'حباب کارتونی فیروزه‌ای با حاشیه دست‌کشیده و گیومه',
    patch: {
      preset: 'quote-bubble-teal',
      displayMode: 'chunks',
      chunkWordCount: 4,
      animation: 'pop',
      fontSizePct: 4.5,
      fontWeight: 800,
      textColor: '#ffffff',
      highlightColor: '#0d9488',
      outlineWidth: 2,
      outlineColor: '#042f2e',
      shadowBlur: 4,
      boxEnabled: true,
      boxColor: '#0d9488',
      boxOpacity: 0.97,
      boxRadius: 28,
      yPositionPct: 17,
      karaokeHighlight: false,
    },
  },
};
