import i18n from '../i18n';

export function verificationText(message: string, values: Record<string, string | number> = {}) {
  const key = message.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
  return i18n.t(`admin.verification.${key}`, { ...values, defaultValue: message });
}
