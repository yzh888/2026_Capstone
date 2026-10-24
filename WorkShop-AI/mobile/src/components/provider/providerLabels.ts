import { ApiError } from '@/src/api/client';
import i18n, { formatLocale } from '@/src/i18n';
import type { PaymentStatus } from '@/src/types/payments';
import type { UserMessage } from '@/src/utils/errors';

// Small label helpers for the provider screens. They return translated text (or a
// UserMessage to translate later), while the stored API values stay unchanged.

export type ProviderPaymentStatus = PaymentStatus | 'unpaid' | 'unavailable';

/** Weekday name for 0 (Sunday) to 6 (Saturday) in the current app language. */
export function weekdayName(dayOfWeek: number, style: 'long' | 'short' = 'long') {
  // 4 January 2026 is a Sunday, so adding dayOfWeek gives the matching weekday.
  return new Intl.DateTimeFormat(formatLocale(), { weekday: style }).format(
    new Date(2026, 0, 4 + dayOfWeek, 12),
  );
}

/** Category names come from the API in English; the seeded categories have translations by slug. */
export function categoryLabel(name: string, slug?: string | null) {
  const key = slug || name.trim().toLowerCase().replace(/\s+/g, '-');
  return i18n.t(`categories.${key}`, { defaultValue: name });
}

/** Keeps an API error (shown in the current language later) or a fallback key for other errors. */
export function failureMessage(error: unknown, fallbackKey: string): UserMessage {
  return error instanceof ApiError ? { error } : { key: fallbackKey };
}

function capitalise(text: string) {
  const locale = formatLocale();
  return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
}

export function accountStatusText(status?: string | null) {
  const value = status?.trim();
  if (!value) return i18n.t('providerWorkspace.profilePage.accountStatusUnavailable');
  const fallback = value.replace(/[_-]+/g, ' ');
  return capitalise(i18n.t(`profile.accountStatus.${value.toLowerCase()}`, { defaultValue: fallback }));
}

export function verificationText(status?: string | null) {
  const value = status?.trim().toLowerCase();
  switch (value) {
    case 'verified': return i18n.t('providerWorkspace.profilePage.verifiedProvider');
    case 'pending': return i18n.t('providerWorkspace.profilePage.verificationPending');
    case 'rejected': return i18n.t('providerWorkspace.profilePage.verificationRejected');
    case 'expired': return i18n.t('providerWorkspace.profilePage.verificationExpired');
    default: {
      if (!value) return i18n.t('providerWorkspace.profilePage.verificationUnavailable');
      const label = i18n.t(`providerWorkspace.verificationStatus.${value}`, { defaultValue: status!.trim() });
      return i18n.t('providerWorkspace.profilePage.verificationOther', { status: label });
    }
  }
}

export function paymentStatusText(status: ProviderPaymentStatus) {
  if (status === 'unpaid') return i18n.t('providerWorkspace.bookingDetail.paymentUnpaid');
  if (status === 'unavailable') return i18n.t('providerWorkspace.bookingDetail.paymentUnavailable');
  return i18n.t(`bookings.paymentStatus.${status}`, { defaultValue: status });
}

const BOOKING_ERROR_KEYS: Record<string, string> = {
  BOOKING_NOT_FOUND: 'bookings.errors.BOOKING_NOT_FOUND',
  INVALID_STATUS_TRANSITION: 'providerWorkspace.bookingDetail.errors.statusChanged',
  PROVIDER_UNAVAILABLE: 'providerWorkspace.bookingDetail.errors.providerUnavailable',
  BOOKING_CONFLICT: 'providerWorkspace.bookingDetail.errors.conflict',
  FORBIDDEN: 'providerWorkspace.bookingDetail.errors.notInAccount',
};

/** Provider booking errors use fixed app messages, so both languages read the same way. */
export function bookingErrorMessage(error: unknown): UserMessage {
  if (error instanceof ApiError) {
    if (BOOKING_ERROR_KEYS[error.code]) return { key: BOOKING_ERROR_KEYS[error.code] };
    if (error.status === 401) return { key: 'bookings.errors.sessionExpired' };
    if (error.status === 404) return { key: 'providerWorkspace.bookingDetail.errors.noLongerAvailable' };
    if (error.status === 429) return { key: 'bookings.errors.tooManyRequests' };
  }
  return { key: 'bookings.errors.generic' };
}
