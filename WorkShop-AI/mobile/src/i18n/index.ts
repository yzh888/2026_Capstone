import { createInstance } from 'i18next';

import { en, tr } from '../locales';
import { DEFAULT_LANGUAGE, isSupportedLanguage, localeForLanguage, type LanguageCode } from './languages';
import { readSavedLanguage, saveLanguage } from './languageStorage';

export { DEFAULT_LANGUAGE, LANGUAGES, type LanguageCode } from './languages';

// Mobile has its own instance so importing it never changes the Web app's i18n singleton.
const i18n = createInstance();

i18n.init({
  resources: { en: { translation: en }, tr: { translation: tr } },
  lng: DEFAULT_LANGUAGE,
  fallbackLng: DEFAULT_LANGUAGE,
  initAsync: false, // translations are bundled, so init finishes before the first render
  interpolation: { escapeValue: false },
  returnNull: false,
});

export function currentLanguage(): LanguageCode {
  return isSupportedLanguage(i18n.language) ? i18n.language : DEFAULT_LANGUAGE;
}

/** The locale used for dates, numbers and currencies in the current language. */
export function formatLocale() {
  return localeForLanguage(currentLanguage());
}

// Set once the user picks a language, so a slow startup read cannot undo that choice.
let userHasChosenLanguage = false;

export async function changeAppLanguage(language: LanguageCode) {
  userHasChosenLanguage = true;
  await i18n.changeLanguage(language);
  await saveLanguage(language);
}

/** Applies a valid saved choice; otherwise the default language stays in place. */
export async function restoreSavedLanguage() {
  const saved = await readSavedLanguage();
  if (userHasChosenLanguage) return;
  if (saved && saved !== i18n.language) await i18n.changeLanguage(saved);
}

export default i18n;
