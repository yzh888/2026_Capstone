import i18n, { currentLanguage } from '../i18n';
import { en } from '../locales';

export function verificationResultCopy(key: keyof typeof en.profile.verificationUi, locale: string = currentLanguage()) {
  return i18n.t(`profile.verificationUi.${key}`, { lng: locale });
}
