import { ApiError } from '../api/client';
import i18n from '../i18n';

// The API writes its own messages in English, so English shows them unchanged.
const API_MESSAGE_LANGUAGE = 'en';

type FieldError = { field?: string; message: string };

/** `details` is a field-error list for validation errors, but other errors use it for objects such as { turn_id }. */
export function apiFieldErrors(error: ApiError): FieldError[] {
  const details: unknown = error.details?.details;
  return Array.isArray(details) ? details.filter((item): item is FieldError => typeof item?.message === 'string') : [];
}

function statusFallback(status: number | null) {
  return i18n.t(`errors.http.${status}`, { defaultValue: i18n.t('errors.http.other') });
}

function translatedApiError(error: ApiError) {
  const fields = apiFieldErrors(error);
  if (fields.length) {
    // Nested fields arrive as paths such as "items.0.title"; the last name is translated.
    const fieldName = (path: string) => path.split('.').filter((part) => !/^\d+$/.test(part)).at(-1) ?? path;
    const messages = fields.map((item) => i18n.t(`errors.field.${fieldName(item.field ?? '')}`, { defaultValue: i18n.t('errors.VALIDATION_ERROR') }));
    return [...new Set(messages)].join(' ');
  }
  if (error.code === 'HTTP_ERROR') return statusFallback(error.status);
  return i18n.t(`errors.${error.code}`, { defaultValue: statusFallback(error.status) });
}

/** An app error whose text is looked up when it is shown, so it follows the current language. */
export class TranslatableError extends Error {
  constructor(readonly key: string, readonly values: Record<string, string | number> = {}) {
    super(i18n.t(key as never, { ...values, lng: 'en' }) as string);
    this.name = 'TranslatableError';
  }
}

export function messageForError(error: unknown): string {
  if (error instanceof TranslatableError) return i18n.t(error.key as never, error.values) as string;
  if (typeof error === 'string') return i18n.t(`errors.${error}`, { defaultValue: i18n.t('errors.generic') });
  if (error instanceof ApiError) {
    if (i18n.language !== API_MESSAGE_LANGUAGE) return translatedApiError(error);
    return error.message || statusFallback(error.status);
  }
  return i18n.t('errors.generic');
}

// A message kept in React state. Storing the key (or the original error) instead of
// translated text lets it follow a language switch without re-running the action.
export type UserMessage = { key: string; values?: Record<string, string | number> } | { error: unknown };

export function userMessageText(message: UserMessage): string {
  if ('error' in message) return messageForError(message.error);
  return i18n.t(message.key as never, message.values ?? {}) as string;
}
