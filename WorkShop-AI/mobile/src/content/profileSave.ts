import i18n, { currentLanguage } from '../i18n';
import { en } from '../locales';

export function profileSaveCopy(key: keyof typeof en.profile.saveFeedback, locale: string = currentLanguage()) {
  return i18n.t(`profile.saveFeedback.${key}`, { lng: locale });
}
