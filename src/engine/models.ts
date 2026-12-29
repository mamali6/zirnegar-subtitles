import type { ModelSpec } from '../types';

export const MODEL_BASE_URL = '/models/';
export const MODEL_FALLBACK_BASE_URL = 'https://dkaraush.github.io/tinyasr/models/';
export const MODEL_CACHE_NAME = 'zirnegar-asr-models-v1';

export const MODELS: ModelSpec[] = [
  { file: 'en-ru-uk.tzf', name: 'English, Russian, Ukrainian', nameFa: 'انگلیسی، روسی، اوکراینی', langs: ['en', 'ru', 'uk'], mb: 33.4, featured: true },
  { file: 'fa.tzf', name: 'Persian', nameFa: 'فارسی', langs: ['fa'], mb: 35.8, featured: true },
  { file: 'ar.tzf', name: 'Arabic (standard + dialects)', nameFa: 'عربی (فصیح و گویش‌ها)', langs: ['ar', 'ar-EG', 'ar-Levantine', 'ar-Gulf', 'ar-IQ', 'ar-MA'], mb: 31.3, featured: true },
  { file: 'tr-az.tzf', name: 'Turkish, Azerbaijani', nameFa: 'ترکی استانبولی، آذربایجانی', langs: ['tr', 'az'], mb: 31.3, featured: true },
  { file: 'fr-de.tzf', name: 'French, German', nameFa: 'فرانسوی، آلمانی', langs: ['fr', 'de'], mb: 32.3, featured: true },
  { file: 'en-es-it-pt.tzf', name: 'Spanish, Italian, Portuguese', nameFa: 'اسپانیایی، ایتالیایی، پرتغالی', langs: ['es', 'it', 'pt'], mb: 32.2, featured: true },
  { file: 'ku.tzf', name: 'Kurdish (Kurmanji, Sorani)', nameFa: 'کردی (کرمانجی، سورانی)', langs: ['ku-Sorani', 'ku-Kurmanji'], mb: 35.1, featured: true },
  { file: 'zh.tzf', name: 'Chinese', nameFa: 'چینی', langs: ['zh-Hans', 'zh-Hant'], mb: 37.2 },
  { file: 'ja.tzf', name: 'Japanese', nameFa: 'ژاپنی', langs: ['ja', 'ja-Hira', 'ja-Kana'], mb: 37.0 },
  { file: 'ko.tzf', name: 'Korean', nameFa: 'کره‌ای', langs: ['ko'], mb: 36.0 },
  { file: 'hi-mr-ur.tzf', name: 'Hindi, Marathi, Urdu', nameFa: 'هندی، مراتی، اردو', langs: ['hi', 'ur', 'mr'], mb: 31.8 },
  { file: 'nl-sv-no-da-is-af.tzf', name: 'Dutch, Swedish, Norwegian, Danish', nameFa: 'هلندی، سوئدی، نروژی، دانمارکی', langs: ['nl', 'sv', 'no-Bokmål', 'da', 'is', 'af'], mb: 36.5 },
  { file: 'pl-cs-sk.tzf', name: 'Polish, Czech, Slovak', nameFa: 'لهستانی، چکی، اسلواکی', langs: ['pl', 'cs', 'sk'], mb: 31.8 },
  { file: 'id-ms.tzf', name: 'Indonesian, Malay', nameFa: 'اندونزیایی، مالایی', langs: ['id', 'ms'], mb: 31.3 },
  { file: 'ka-hy.tzf', name: 'Georgian, Armenian', nameFa: 'گرجی، ارمنی', langs: ['ka', 'hy'], mb: 35.1 },
  { file: 'tg.tzf', name: 'Tajik', nameFa: 'تاجیکی', langs: ['tg'], mb: 35.0 },
  { file: 'uz.tzf', name: 'Uzbek', nameFa: 'ازبکی', langs: ['uz-Latn', 'uz-Cyrl'], mb: 34.2 },
];

export const LANG_LABELS_FA: Record<string, string> = {
  auto: 'تشخیص خودکار زبان',
  fa: 'فارسی',
  en: 'انگلیسی',
  ru: 'روسی',
  uk: 'اوکراینی',
  ar: 'عربی (فصیح)',
  'ar-EG': 'عربی (مصری)',
  'ar-Levantine': 'عربی (شامی)',
  'ar-Gulf': 'عربی (خلیجی)',
  'ar-IQ': 'عربی (عراقی)',
  'ar-MA': 'عربی (مغربی)',
  tr: 'ترکی استانبولی',
  az: 'ترکی آذربایجانی',
  fr: 'فرانسوی',
  de: 'آلمانی',
  es: 'اسپانیایی',
  it: 'ایتالیایی',
  pt: 'پرتغالی',
  'ku-Sorani': 'کردی سورانی',
  'ku-Kurmanji': 'کردی کرمانجی',
  'zh-Hans': 'چینی ساده',
  'zh-Hant': 'چینی سنتی',
  ja: 'ژاپنی',
  ko: 'کره‌ای',
  hi: 'هندی',
  ur: 'اردو',
  mr: 'مراتی',
  nl: 'هلندی',
  sv: 'سوئدی',
  'no-Bokmål': 'نروژی',
  da: 'دانمارکی',
  is: 'ایسلندی',
  af: 'آفریکانس',
  pl: 'لهستانی',
  cs: 'چکی',
  sk: 'اسلواکی',
  id: 'اندونزیایی',
  ms: 'مالایی',
  ka: 'گرجی',
  hy: 'ارمنی',
  tg: 'تاجیکی',
  'uz-Latn': 'ازبکی',
  'uz-Cyrl': 'ازبکی (سیریلیک)',
};

export const MODEL_BY_LANG: Record<string, string> = {};
for (const m of MODELS) {
  for (const l of m.langs) {
    MODEL_BY_LANG[l] = m.file;
    const base = l.split('-')[0].toLowerCase();
    if (!MODEL_BY_LANG[base]) MODEL_BY_LANG[base] = m.file;
  }
}
MODEL_BY_LANG['kmr'] = 'ku.tzf';
MODEL_BY_LANG['ckb'] = 'ku.tzf';

export const LID_CODE_MAP: Record<string, string> = {
  kmr: 'ku-Kurmanji',
  ckb: 'ku-Sorani',
  zh: 'zh-Hans',
  no: 'no-Bokmål',
  uz: 'uz-Latn',
};

export function getLangLabel(lang: string): string {
  return LANG_LABELS_FA[lang] || LANG_LABELS_FA[lang.split('-')[0]] || lang;
}

export function resolveModelCode(file: string, lang: string): string {
  const spec = MODELS.find((m) => m.file === file);
  if (!spec) return lang;
  const mapped = LID_CODE_MAP[lang] || lang;
  if (spec.langs.includes(mapped)) return mapped;
  const base = mapped.split('-')[0].toLowerCase();
  return spec.langs.find((l) => l.split('-')[0].toLowerCase() === base) || spec.langs[0];
}
