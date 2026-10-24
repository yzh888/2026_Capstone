import { ApiError } from '../api/client';
import i18n from '../i18n';
import type { BookingStatus } from '../types/bookings';
import type { Location } from '../types/serviceRequests';
import type { UserMessage } from './errors';
import { formatDateTime, formatMoney } from './format';

/** The label shown for a booking status; the status value itself is never changed. */
export function bookingStatusLabel(status: BookingStatus) {
  return i18n.t(`bookings.status.${status}`, { defaultValue: status });
}

/** Booking times are shown in the device time zone, which the screens name next to the time. */
export function formatBookingDateTime(value: string) {
  return formatDateTime(value) || i18n.t('bookings.sections.dateUnavailable');
}

export function formatBookingMoney(amountMinor: number, currency: string) {
  return formatMoney(amountMinor, currency);
}

export function formatBookingLocation(location: Location | null) {
  if (!location) return i18n.t('bookings.detail.locationUnavailable');
  return [location.address, location.district, location.city].filter(Boolean).join(', ');
}

/** Message for an error while loading or cancelling a booking on the customer detail screen. */
export function customerBookingError(error: unknown): UserMessage {
  if (error instanceof ApiError) {
    if (error.code === 'BOOKING_NOT_FOUND') return { key: 'bookings.errors.BOOKING_NOT_FOUND' };
    if (error.code === 'INVALID_STATUS_TRANSITION') return { key: 'bookings.customerDetail.invalidTransition' };
    if (error.code === 'FORBIDDEN') return { key: 'bookings.customerDetail.notInAccount' };
    if (error.status === 401) return { key: 'bookings.errors.sessionExpired' };
    if (error.status === 404) return { key: 'bookings.customerDetail.noLongerAvailable' };
    if (error.status === 429) return { key: 'errors.RATE_LIMITED' };
  }
  return { key: 'bookings.errors.generic' };
}
