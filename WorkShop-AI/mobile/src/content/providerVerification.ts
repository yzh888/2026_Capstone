import i18n from '../i18n';
import { en } from '../locales';

const messages: Record<string, string> = en.profile.verification;

export function verificationCopy(message: string) {
  const key = message.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
  return Object.prototype.hasOwnProperty.call(messages, key) ? i18n.t(`profile.verification.${key}`) : message;
}
