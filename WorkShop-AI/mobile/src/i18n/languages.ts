// `locale` is used for dates, numbers and currencies shown in that language.
export const LANGUAGES = [
  { code: 'en', label: 'English', locale: 'en-AU' },
  { code: 'tr', label: 'Türkçe', locale: 'tr-TR' },
] as const;

export type LanguageCode = (typeof LANGUAGES)[number]['code'];

// Change this to 'tr' to make Turkish the default for people who have not chosen a language.
export const DEFAULT_LANGUAGE: LanguageCode = 'en';

export function isSupportedLanguage(value: unknown): value is LanguageCode {
  return LANGUAGES.some((language) => language.code === value);
}

export function localeForLanguage(code: string) {
  const match = LANGUAGES.find((language) => language.code === code);
  return match?.locale ?? LANGUAGES.find((language) => language.code === DEFAULT_LANGUAGE)!.locale;
}
