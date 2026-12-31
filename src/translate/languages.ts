export interface TranslateLang {
  code: string;
  nameFa: string;
  nameEn: string;
  nativeName: string;
  featured?: boolean;
}

export const TRANSLATE_LANGS: TranslateLang[] = [
  { code: 'fa', nameFa: 'فارسی', nameEn: 'Persian', nativeName: 'فارسی', featured: true },
  { code: 'en', nameFa: 'انگلیسی', nameEn: 'English', nativeName: 'English', featured: true },
  { code: 'ar', nameFa: 'عربی', nameEn: 'Arabic', nativeName: 'العربية', featured: true },
  { code: 'tr', nameFa: 'ترکی استانبولی', nameEn: 'Turkish', nativeName: 'Türkçe', featured: true },
  { code: 'de', nameFa: 'آلمانی', nameEn: 'German', nativeName: 'Deutsch', featured: true },
  { code: 'fr', nameFa: 'فرانسوی', nameEn: 'French', nativeName: 'Français', featured: true },
  { code: 'es', nameFa: 'اسپانیایی', nameEn: 'Spanish', nativeName: 'Español', featured: true },
  { code: 'ru', nameFa: 'روسی', nameEn: 'Russian', nativeName: 'Русский', featured: true },
  { code: 'it', nameFa: 'ایتالیایی', nameEn: 'Italian', nativeName: 'Italiano', featured: true },
  { code: 'zh', nameFa: 'چینی', nameEn: 'Chinese', nativeName: '中文', featured: true },
  { code: 'ja', nameFa: 'ژاپنی', nameEn: 'Japanese', nativeName: '日本語', featured: true },
  { code: 'ko', nameFa: 'کره‌ای', nameEn: 'Korean', nativeName: '한국어', featured: true },
  { code: 'ku', nameFa: 'کردی', nameEn: 'Kurdish', nativeName: 'Kurdî', featured: true },
  { code: 'az', nameFa: 'ترکی آذربایجانی', nameEn: 'Azerbaijani', nativeName: 'Azərbaycan' },
  { code: 'tg', nameFa: 'تاجیکی', nameEn: 'Tajik', nativeName: 'Тоҷикӣ' },
  { code: 'ps', nameFa: 'پشتو', nameEn: 'Pashto', nativeName: 'پښتو' },
  { code: 'ur', nameFa: 'اردو', nameEn: 'Urdu', nativeName: 'اردو' },
  { code: 'hi', nameFa: 'هندی', nameEn: 'Hindi', nativeName: 'हिन्दी' },
  { code: 'pt', nameFa: 'پرتغالی', nameEn: 'Portuguese', nativeName: 'Português' },
  { code: 'nl', nameFa: 'هلندی', nameEn: 'Dutch', nativeName: 'Nederlands' },
  { code: 'pl', nameFa: 'لهستانی', nameEn: 'Polish', nativeName: 'Polski' },
  { code: 'uk', nameFa: 'اوکراینی', nameEn: 'Ukrainian', nativeName: 'Українська' },
  { code: 'sv', nameFa: 'سوئدی', nameEn: 'Swedish', nativeName: 'Svenska' },
  { code: 'no', nameFa: 'نروژی', nameEn: 'Norwegian', nativeName: 'Norsk' },
  { code: 'da', nameFa: 'دانمارکی', nameEn: 'Danish', nativeName: 'Dansk' },
  { code: 'fi', nameFa: 'فنلاندی', nameEn: 'Finnish', nativeName: 'Suomi' },
  { code: 'cs', nameFa: 'چکی', nameEn: 'Czech', nativeName: 'Čeština' },
  { code: 'el', nameFa: 'یونانی', nameEn: 'Greek', nativeName: 'Ελληνικά' },
  { code: 'he', nameFa: 'عبری', nameEn: 'Hebrew', nativeName: 'עברית' },
  { code: 'hy', nameFa: 'ارمنی', nameEn: 'Armenian', nativeName: 'Հայերեն' },
  { code: 'ka', nameFa: 'گرجی', nameEn: 'Georgian', nativeName: 'ქართული' },
  { code: 'uz', nameFa: 'ازبکی', nameEn: 'Uzbek', nativeName: 'Oʼzbekcha' },
  { code: 'kk', nameFa: 'قزاقی', nameEn: 'Kazakh', nativeName: 'Қазақша' },
  { code: 'id', nameFa: 'اندونزیایی', nameEn: 'Indonesian', nativeName: 'Bahasa Indonesia' },
  { code: 'ms', nameFa: 'مالایی', nameEn: 'Malay', nativeName: 'Bahasa Melayu' },
  { code: 'vi', nameFa: 'ویتنامی', nameEn: 'Vietnamese', nativeName: 'Tiếng Việt' },
  { code: 'th', nameFa: 'تایلندی', nameEn: 'Thai', nativeName: 'ไทย' },
  { code: 'ro', nameFa: 'رومانیایی', nameEn: 'Romanian', nativeName: 'Română' },
  { code: 'hu', nameFa: 'مجاری', nameEn: 'Hungarian', nativeName: 'Magyar' },
  { code: 'bg', nameFa: 'بلغاری', nameEn: 'Bulgarian', nativeName: 'Български' },
  { code: 'sr', nameFa: 'صربی', nameEn: 'Serbian', nativeName: 'Српски' },
  { code: 'hr', nameFa: 'کرواتی', nameEn: 'Croatian', nativeName: 'Hrvatski' },
  { code: 'bn', nameFa: 'بنگالی', nameEn: 'Bengali', nativeName: 'বাংলা' },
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
