import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { en, tr } from './locales';

// `locale` is used for dates and numbers shown in that language.
export const LANGUAGES = [
  { code: 'en', label: 'English', locale: 'en-GB' },
  { code: 'tr', label: 'Türkçe', locale: 'tr-TR' },
];
// Change this to 'tr' to make Turkish the default for new visitors.
export const DEFAULT_LANGUAGE = 'en';
const STORAGE_KEY = 'workshop-ai.language';

export function initialLanguage() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved && LANGUAGES.some((language) => language.code === saved) ? saved : DEFAULT_LANGUAGE;
  } catch {
    return DEFAULT_LANGUAGE;
  }
}

export function formatLocale() {
  const current = LANGUAGES.find((language) => language.code === i18n.language);
  return current?.locale ?? LANGUAGES.find((language) => language.code === DEFAULT_LANGUAGE)!.locale;
}

i18n.on('languageChanged', (language) => {
  // <html lang> drives screen-reader pronunciation and CSS text-transform (Turkish İ/ı).
  document.documentElement.lang = language;
  try {
    localStorage.setItem(STORAGE_KEY, language);
  } catch {
    // Storage can be blocked; the choice then lasts until the page is reloaded.
  }
});

i18n.use(initReactI18next).init({
  resources: { tr: { translation: tr }, en: { translation: en } },
  lng: initialLanguage(),
  fallbackLng: DEFAULT_LANGUAGE,
  initAsync: false, // translations are bundled, so init finishes before the first render
  interpolation: { escapeValue: false },
});

export default i18n;
