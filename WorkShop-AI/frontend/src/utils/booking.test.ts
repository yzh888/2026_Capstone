import { afterEach, describe, expect, it } from 'vitest';
import { activeBooking, bookingActions, bookingConversations, bookingError, bookingLabel, BookingTimeError, bookingTimes, localInput, ownsBooking } from './booking';
import i18n from '../i18n';
import { ApiError } from '../api/client';
import { userMessageText } from './errors';
import type { Booking, Conversation } from '../types/api';
const b = { id: 'b', customerId: 'c', providerId: 'p', quoteId: 'q', serviceRequestId: 'r', status: 'pending' } as Booking;
it('separates dual roles using participant IDs', () => {
  expect(ownsBooking(b, 'customer', 'c')).toBe(true);
  expect(ownsBooking(b, 'customer', 'other')).toBe(false);
  expect(ownsBooking(b, 'provider', 'provider-user', 'p')).toBe(true);
  expect(ownsBooking(b, 'provider', 'c', 'p')).toBe(false);
  expect(ownsBooking(b, 'provider', 'provider-user', 'another')).toBe(false);
});
it.each([
  ['pending', ['cancelled'], ['confirmed', 'cancelled']],
  ['confirmed', ['cancelled'], ['in_progress', 'cancelled']],
  ['in_progress', [], ['completed']], ['completed', [], []], ['cancelled', [], []],
] as const)('restricts actions for %s', (status, customer, provider) => {
  expect(bookingActions(status, 'customer')).toEqual(customer);
  expect(bookingActions(status, 'provider')).toEqual(provider);
});
it('blocks rebooking after completed or another non-cancelled booking, including same request with another quote', () => {
  expect(activeBooking([{ ...b, status: 'cancelled' }], 'c', 'r', 'q')).toBeUndefined();
  expect(activeBooking([{ ...b, status: 'completed', quoteId: 'other' }], 'c', 'r', 'q')?.status).toBe('completed');
});
it('only links the correct pair and context, preferring the request conversation', () => {
  const c = { id: 'right', customerId: 'c', providerId: 'p', serviceRequestId: 'r', bookingId: null } as Conversation;
  const items = [c, { ...c, id: 'general', serviceRequestId: null }, { ...c, id: 'wrong-provider', providerId: 'other' }, { ...c, id: 'wrong-customer', customerId: 'other' }, { ...c, id: 'old-booking', bookingId: 'old' }, { ...c, id: 'booking-only', serviceRequestId: null, bookingId: 'b' }];
  expect(bookingConversations(items, b).map(c => c.id)).toEqual(['right']);
  expect(bookingConversations(items.slice(1), b).map(c => c.id)).toEqual(['booking-only']);
});
describe('local time inputs', () => {
  it('round trips local wall time to an ISO instant', () => {
    const result = bookingTimes('2035-01-10T10:00', '2035-01-10T11:00', 0);
    expect(result.startsAt).toMatch(/Z$/);
    expect(localInput(result.startsAt)).toBe('2035-01-10T10:00');
  });
  it('rejects missing, invalid, past and reversed times', () => {
    for (const [s, e] of [['', ''], ['bad', 'bad'], ['2000-01-01T10:00', '2000-01-01T11:00'], ['2035-01-01T12:00', '2035-01-01T11:00'], ['2035-02-30T10:00', '2035-02-30T11:00']]) expect(() => bookingTimes(s, e)).toThrow();
  });
});
it('never exposes conflict identifiers from server messages or details', () => {
  expect(userMessageText(bookingError(new ApiError('Conflict with private-booking-id', 409, 'BOOKING_CONFLICT', undefined)))).not.toContain('private-booking-id');
  expect(userMessageText(bookingError(new Error('sensitive detail')))).not.toContain('sensitive');
});
describe('Turkish booking text', () => {
  afterEach(async () => { await i18n.changeLanguage('en'); });
  it('translates status labels, errors and time validation', async () => {
    await i18n.changeLanguage('tr');
    expect(bookingLabel('cancelled')).toBe('İptal edildi');
    expect(userMessageText(bookingError(new ApiError('Conflict', 409, 'BOOKING_CONFLICT', undefined)))).toBe('Bu saat artık müsait değil. Başka bir saat seçin.');
    expect(() => bookingTimes('2035-01-01T12:00', '2035-01-01T11:00')).toThrow('Bitiş saati başlangıç saatinden sonra olmalıdır.');
    try { bookingTimes('2000-01-01T10:00', '2000-01-01T11:00'); } catch (e) { expect((e as BookingTimeError).reason).toBe('past'); }
  });
});
