const messages = {
  en: { profileSaved: 'Profile changes saved.', businessSaved: 'Business details saved.', saving: 'Saving…', save: 'Save' },
  tr: { profileSaved: 'Profil değişiklikleri kaydedildi.', businessSaved: 'İşletme bilgileri kaydedildi.', saving: 'Kaydediliyor…', save: 'Kaydet' },
} as const;
export function profileSaveCopy(key: keyof typeof messages.en, locale = Intl.DateTimeFormat().resolvedOptions().locale) {
  return messages[locale.toLowerCase().startsWith('tr') ? 'tr' : 'en'][key];
}
