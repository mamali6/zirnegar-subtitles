export interface TranslateLang {
  code: string;
  nameFa: string;
  nativeName: string;
  featured?: boolean;
}

export const TRANSLATE_LANGS: TranslateLang[] = [
  { code: 'fa', nameFa: 'فارسی', nativeName: 'فارسی', featured: true },
  { code: 'en', nameFa: 'انگلیسی', nativeName: 'English', featured: true },
  { code: 'ar', nameFa: 'عربی', nativeName: 'العربية', featured: true },
  { code: 'tr', nameFa: 'ترکی استانبولی', nativeName: 'Türkçe', featured: true },
  { code: 'de', nameFa: 'آلمانی', nativeName: 'Deutsch', featured: true },
  { code: 'fr', nameFa: 'فرانسوی', nativeName: 'Français', featured: true },
  { code: 'es', nameFa: 'اسپانیایی', nativeName: 'Español', featured: true },
  { code: 'ru', nameFa: 'روسی', nativeName: 'Русский', featured: true },
  { code: 'it', nameFa: 'ایتالیایی', nativeName: 'Italiano', featured: true },
  { code: 'zh', nameFa: 'چینی', nativeName: '中文', featured: true },
  { code: 'ja', nameFa: 'ژاپنی', nativeName: '日本語', featured: true },
  { code: 'ko', nameFa: 'کره‌ای', nativeName: '한국어', featured: true },
  { code: 'ku', nameFa: 'کردی', nativeName: 'Kurdî', featured: true },
  { code: 'az', nameFa: 'ترکی آذربایجانی', nativeName: 'Azərbaycan' },
  { code: 'tg', nameFa: 'تاجیکی', nativeName: 'Тоҷикӣ' },
  { code: 'ps', nameFa: 'پشتو', nativeName: 'پښتو' },
  { code: 'ur', nameFa: 'اردو', nativeName: 'اردو' },
  { code: 'hi', nameFa: 'هندی', nativeName: 'हिन्दी' },
  { code: 'pt', nameFa: 'پرتغالی', nativeName: 'Português' },
  { code: 'nl', nameFa: 'هلندی', nativeName: 'Nederlands' },
  { code: 'pl', nameFa: 'لهستانی', nativeName: 'Polski' },
  { code: 'uk', nameFa: 'اوکراینی', nativeName: 'Українська' },
  { code: 'sv', nameFa: 'سوئدی', nativeName: 'Svenska' },
  { code: 'no', nameFa: 'نروژی', nativeName: 'Norsk' },
  { code: 'da', nameFa: 'دانمارکی', nativeName: 'Dansk' },
  { code: 'fi', nameFa: 'فنلاندی', nativeName: 'Suomi' },
  { code: 'cs', nameFa: 'چکی', nativeName: 'Čeština' },
  { code: 'el', nameFa: 'یونانی', nativeName: 'Ελληνικά' },
  { code: 'he', nameFa: 'عبری', nativeName: 'עברית' },
  { code: 'hy', nameFa: 'ارمنی', nativeName: 'Հայերեն' },
  { code: 'ka', nameFa: 'گرجی', nativeName: 'ქართული' },
  { code: 'uz', nameFa: 'ازبکی', nativeName: 'Oʼzbekcha' },
  { code: 'kk', nameFa: 'قزاقی', nativeName: 'Қазақша' },
  { code: 'id', nameFa: 'اندونزیایی', nativeName: 'Bahasa Indonesia' },
  { code: 'ms', nameFa: 'مالایی', nativeName: 'Bahasa Melayu' },
  { code: 'vi', nameFa: 'ویتنامی', nativeName: 'Tiếng Việt' },
  { code: 'th', nameFa: 'تایلندی', nativeName: 'ไทย' },
  { code: 'ro', nameFa: 'رومانیایی', nativeName: 'Română' },
  { code: 'hu', nameFa: 'مجاری', nativeName: 'Magyar' },
  { code: 'bg', nameFa: 'بلغاری', nativeName: 'Български' },
  { code: 'sr', nameFa: 'صربی', nativeName: 'Српски' },
  { code: 'hr', nameFa: 'کرواتی', nativeName: 'Hrvatski' },
  { code: 'bn', nameFa: 'بنگالی', nativeName: 'বাংলা' },
];

export function normalizeTranslateLang(code: string): string {
  const base = (code || 'en').split('-')[0].toLowerCase();
  if (TRANSLATE_LANGS.some((l) => l.code === base)) return base;
  return 'en';
}

export function getTranslateLangLabel(code: string): string {
  const found = TRANSLATE_LANGS.find((l) => l.code === code);
  return found ? `${found.nameFa} (${found.nativeName})` : code;
}
