import { ApiError } from '../api/client';
import type { Booking, BookingStatus, Conversation } from '../types/api';
export type BookingRole = 'customer' | 'provider';
export const bookingStatuses: BookingStatus[] = ['pending', 'confirmed', 'in_progress', 'completed', 'cancelled'];
export const bookingLabels: Record<BookingStatus, string> = { pending: 'Awaiting provider confirmation', confirmed: 'Confirmed', in_progress: 'In progress', completed: 'Completed', cancelled: 'Cancelled' };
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
export function bookingError(error: unknown) {
  if (error instanceof ApiError) {
    const messages: Record<string, string> = {
      QUOTE_NOT_ACCEPTED: 'This quote is no longer accepted. Review your request before booking.',
      BOOKING_EXISTS: 'This request or quote already has a booking. Check your bookings before continuing.',
      PROVIDER_UNAVAILABLE: 'The provider is unavailable at this time. Choose another time.',
      BOOKING_CONFLICT: 'This time is no longer available. Choose another time.',
      INVALID_STATUS_TRANSITION: 'The booking status changed or this action is no longer available. The latest status will be loaded.',
      FORBIDDEN: 'You do not have permission to access this booking in this workspace.',
      BOOKING_NOT_FOUND: 'This booking could not be found.',
      QUOTE_NOT_FOUND: 'This quote could not be found.',
      INVALID_LOCATION: 'Choose a valid service location.',
      SESSION_CHANGED: 'Your account changed. Reload this page.',
    };
    if (messages[error.code]) return messages[error.code];
    if (error.status === 429) return 'Too many requests. Please wait a few minutes before refreshing or trying again.';
    if (error.status === 401) return 'Your session expired. Sign in again.';
    if (error.status === 403) return 'You do not have permission to access this information.';
    if (error.status === 404) return 'This information is no longer available.';
  }
  return 'Unable to complete this request. Check your connection and try again.';
}
export function uncertain(error: unknown) { return !(error instanceof ApiError) || error.status === null || error.status >= 500; }
export const inputTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
export function localInput(iso: string | null) {
  if (!iso || !Number.isFinite(new Date(iso).getTime())) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
export function bookingTimes(start: string, end: string, now = Date.now()) {
  const s = new Date(start), e = new Date(end);
  if (!start || !end || !Number.isFinite(s.getTime()) || !Number.isFinite(e.getTime()) || localInput(s.toISOString()) !== start || localInput(e.toISOString()) !== end) throw new Error('Enter valid start and end times.');
  if (s.getTime() <= now) throw new Error('Start time must be in the future.');
  if (e <= s) throw new Error('End time must be later than start time.');
  return { startsAt: s.toISOString(), endsAt: e.toISOString() };
}
export function bookingTime(value: string) {
  return new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}
