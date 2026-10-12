import { ApiError } from '../api/client';
import i18n from '../i18n';

// The API writes its own messages in English, so English shows them unchanged.
const API_MESSAGE_LANGUAGE = 'en';

function statusFallback(status: number | null) {
  return i18n.t(`errors.http.${status}`, { defaultValue: i18n.t('errors.http.other') });
}

function translatedApiError(error: ApiError) {
  const fields = error.details?.details ?? [];
  if (fields.length) {
    const messages = fields.map((item) => i18n.t(`errors.field.${item.field}`, { defaultValue: i18n.t('errors.VALIDATION_ERROR') }));
    return [...new Set(messages)].join(' ');
  }
  if (error.code === 'HTTP_ERROR') return statusFallback(error.status);
  return i18n.t(`errors.${error.code}`, { defaultValue: statusFallback(error.status) });
}

export function messageForError(error: unknown): string {
  if (typeof error === 'string') return i18n.t(`errors.${error}`, { defaultValue: i18n.t('errors.generic') });
  if (error instanceof ApiError) {
    if (i18n.language !== API_MESSAGE_LANGUAGE) return translatedApiError(error);
    const detail = error.details?.details?.map((item) => item.message).join(' ');
    return detail || error.message;
  }
  return error instanceof Error ? error.message : i18n.t('errors.generic');
}
