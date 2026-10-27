import i18n from '../i18n';

// This review workspace intentionally uses the requested English copy in every
// language setting, while keeping its messages in the existing admin catalogue.
export function verificationText(message: string, values: Record<string, string | number> = {}) {
  const key = message.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
  return i18n.t(`admin.verification.${key}`, { ...values, lng: 'en', defaultValue: message });
}
