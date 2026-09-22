import { ApiError } from '../api/client';
import i18n from '../i18n';

export function messageForError(error: unknown): string {
  if (typeof error === 'string') return i18n.t(`errors.${error}`, { defaultValue: i18n.t('errors.generic') });
  if (error instanceof ApiError) {
    const details = error.details?.details;
    if (details?.length) {
      return details.map((item) => i18n.t(`errors.field.${item.field}`, { defaultValue: item.message })).join(' ');
    }
    if (error.code === 'HTTP_ERROR') {
      return i18n.t(`errors.http.${error.status}`, { defaultValue: i18n.t('errors.http.other') });
    }
    return i18n.t(`errors.${error.code}`, { defaultValue: error.message });
  }
  return error instanceof Error ? error.message : i18n.t('errors.generic');
}
