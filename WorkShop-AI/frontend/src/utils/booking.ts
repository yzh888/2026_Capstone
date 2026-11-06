import { ApiError } from '../api/client';
import type { Booking, BookingStatus, Conversation } from '../types/api';
import i18n, { formatLocale } from '../i18n';
import { TranslatableError, type UserMessage } from './errors';
export type BookingRole = 'customer' | 'provider';
export const bookingStatuses: BookingStatus[] = ['pending', 'confirmed', 'in_progress', 'completed', 'cancelled'];
export function bookingLabel(status: BookingStatus) { return i18n.t(`bookings.status.${status}`); }
export function ownsBooking(b: Booking, role: BookingRole, userId: string, providerId?: string) {
  return role === 'customer' ? b.customerId === userId : !!providerId && b.providerId === providerId && b.customerId !== userId;
}
export function bookingActions(status: BookingStatus, role: BookingRole): Exclude<BookingStatus, 'pending'>[] {
  if (status === 'pending') return role === 'provider' ? ['confirmed', 'cancelled'] : ['cancelled'];
  if (status === 'confirmed') return role === 'provider' ? ['in_progress', 'cancelled'] : ['cancelled'];
  return status === 'in_progress' && role === 'provider' ? ['completed'] : [];
}
export function activeBooking(items: Booking[], customerId: string, requestId: string, quoteId: string) {
  return items.find(b => b.customerId === customerId && b.status !== 'cancelled' && (b.serviceRequestId === requestId || b.quoteId === quoteId));
}
export function bookingConversations(items: Conversation[], b: Booking) {
  const pair = items.filter(c => c.customerId === b.customerId && c.providerId === b.providerId);
  const request = pair.filter(c => c.serviceRequestId === b.serviceRequestId && (!c.bookingId || c.bookingId === b.id));
  return request.length ? request : pair.filter(c => c.bookingId === b.id && (!c.serviceRequestId || c.serviceRequestId === b.serviceRequestId));
}
const bookingErrorCodes = ['QUOTE_NOT_ACCEPTED', 'QUOTE_TIME_MISMATCH', 'BOOKING_EXISTS', 'PROVIDER_UNAVAILABLE', 'BOOKING_CONFLICT', 'BOOKING_PAYMENT_REQUIRED', 'INVALID_STATUS_TRANSITION', 'FORBIDDEN', 'BOOKING_NOT_FOUND', 'QUOTE_NOT_FOUND', 'INVALID_LOCATION', 'SESSION_CHANGED'] as const;
type BookingErrorCode = typeof bookingErrorCodes[number];
export function bookingError(error: unknown, { timeWindowConfirmed = false }: { timeWindowConfirmed?: boolean } = {}): UserMessage {
  if (error instanceof ApiError) {
    if (timeWindowConfirmed && ['BOOKING_CONFLICT', 'PROVIDER_UNAVAILABLE'].includes(error.code)) return { key: 'bookings.errors.fixedTimeUnavailable' };
    if (bookingErrorCodes.includes(error.code as BookingErrorCode)) return { key: `bookings.errors.${error.code}` };
    if (error.status === 429) return { key: 'bookings.errors.tooManyRequests' };
    if (error.status === 401) return { key: 'bookings.errors.sessionExpired' };
    if (error.status === 403) return { key: 'bookings.errors.forbidden' };
    if (error.status === 404) return { key: 'bookings.errors.notFound' };
  }
  return { key: 'bookings.errors.generic' };
}
export function uncertain(error: unknown) { return !(error instanceof ApiError) || error.status === null || error.status >= 500; }
export const inputTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
export function localInput(iso: string | null) {
  if (!iso || !Number.isFinite(new Date(iso).getTime())) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
// `reason` tells the form which field to mark, independent of the message language.
export class BookingTimeError extends TranslatableError {
  reason: 'invalid' | 'past' | 'order';
  constructor(reason: 'invalid' | 'past' | 'order', key: string) { super(key); this.reason = reason; }
}
export function bookingTimes(start: string, end: string, now = Date.now()) {
  const s = new Date(start), e = new Date(end);
  if (!start || !end || !Number.isFinite(s.getTime()) || !Number.isFinite(e.getTime()) || localInput(s.toISOString()) !== start || localInput(e.toISOString()) !== end) throw new BookingTimeError('invalid', 'bookings.validation.invalidTimes');
  if (s.getTime() <= now) throw new BookingTimeError('past', 'bookings.validation.startInPast');
  if (e <= s) throw new BookingTimeError('order', 'bookings.validation.endBeforeStart');
  return { startsAt: s.toISOString(), endsAt: e.toISOString() };
}
export function bookingTime(value: string) {
  return new Date(value).toLocaleString(formatLocale(), { dateStyle: 'medium', timeStyle: 'short' });
}
