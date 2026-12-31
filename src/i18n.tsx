import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

export type UiLang = 'fa' | 'en';

interface I18nContextValue {
  lang: UiLang;
  isEn: boolean;
  setLang: (l: UiLang) => void;
  toggleLang: () => void;
  tr: (fa: string, en: string) => string;
}

const STORAGE_KEY = 'zirnegar-ui-lang';

const I18nContext = createContext<I18nContextValue>({
  lang: 'fa',
  isEn: false,
  setLang: () => {},
  toggleLang: () => {},
  tr: (fa) => fa,
});

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<UiLang>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'en' || saved === 'fa') return saved;
    } catch {
      // ignore
    }
    return 'fa';
  });

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'en' ? 'ltr' : 'rtl';
    document.title =
      lang === 'en'
        ? 'Zirnegar — Offline AI Subtitle Studio'
        : 'زیرنگار — استودیوی هوشمند و آفلاین زیرنویس';
    try {
      localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      // ignore
    }
  }, [lang]);

  const value = useMemo<I18nContextValue>(
    () => ({
      lang,
      isEn: lang === 'en',
      setLang: setLangState,
      toggleLang: () => setLangState((prev) => (prev === 'fa' ? 'en' : 'fa')),
      tr: (fa: string, en: string) => (lang === 'en' ? en : fa),
    }),
    [lang]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
