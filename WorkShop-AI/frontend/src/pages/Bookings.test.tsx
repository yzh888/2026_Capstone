import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useAuth } from '../auth/AuthContext';
import { bookingsApi } from '../api/bookings';
import { supportApi } from '../api/support';
import { paymentsApi } from '../api/payments';
import { ApiError } from '../api/client';
import { BookingsPage } from './BookingsPage';
import { NewBookingPage } from './NewBookingPage';
import { BookingDetailPage } from './BookingDetailPage';
import { UpcomingBookings } from '../components/bookings/BookingShared';
import i18n from '../i18n';
import { formatMinorCurrency } from '../utils/currency';
import type { Booking, Location, Payment, ProviderProfile, Quote, ServiceRequest } from '../types/api';
vi.mock('../auth/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../api/bookings', () => ({ bookingsApi: { all: vi.fn(), get: vi.fn(), quote: vi.fn(), request: vi.fn(), provider: vi.fn(), ownProvider: vi.fn(), locations: vi.fn(), create: vi.fn(), update: vi.fn() } }));
vi.mock('../api/payments', () => ({ paymentsApi: { all: vi.fn() } }));
vi.mock('../api/support', () => ({ supportApi: { customerActivityNotifications: vi.fn(), providerUnreadMessageNotifications: vi.fn(), providerActivityNotifications: vi.fn(), listAll: vi.fn() } }));
const booking: Booking = { id: 'b1', customerId: 'c', providerId: 'p', quoteId: 'q', serviceRequestId: 'r', serviceId: null, locationId: 'l', startsAt: '2035-01-10T00:00:00Z', endsAt: '2035-01-10T01:00:00Z', agreedPriceMinor: 18000, currency: 'AUD', status: 'pending', createdAt: '', updatedAt: '' };
const quote = { id: 'q', serviceRequestId: 'r', providerId: 'p', serviceId: null, amountMinor: 18000, currency: 'AUD', status: 'accepted', message: 'Repair circuit', proposedStartAt: null, proposedEndAt: null } as Quote;
const request = { id: 'r', customerId: 'c', rawQuery: 'Electrical work', status: 'quoted', locationId: 'l', preferredStartAt: booking.startsAt, preferredEndAt: booking.endsAt } as ServiceRequest;
const paidRecord: Payment = { id: 'pay1', bookingId: 'b1', payerId: 'c', processor: 'stripe', externalPaymentId: 'pi_1', amountMinor: 18000, currency: 'AUD', status: 'succeeded', paidAt: '2035-01-02T00:00:00Z', createdAt: '2035-01-02T00:00:00Z', updatedAt: '' };
function auth(id = 'c') { vi.mocked(useAuth).mockReturnValue({ user: { id, roles: ['customer', 'provider'] } } as ReturnType<typeof useAuth>); }
beforeEach(() => {
  vi.resetAllMocks(); sessionStorage.clear(); auth();
  vi.mocked(supportApi.customerActivityNotifications).mockResolvedValue([]);
  vi.mocked(supportApi.providerUnreadMessageNotifications).mockResolvedValue([]);
  vi.mocked(supportApi.providerActivityNotifications).mockResolvedValue({ requests: [], bookings: [] });
  vi.mocked(bookingsApi.all).mockResolvedValue([]);
  vi.mocked(bookingsApi.get).mockResolvedValue({ booking });
  vi.mocked(bookingsApi.quote).mockResolvedValue({ quote });
  vi.mocked(bookingsApi.request).mockResolvedValue({ serviceRequest: request });
  vi.mocked(bookingsApi.provider).mockResolvedValue({ provider: { id: 'p', businessName: 'Real Provider' } as ProviderProfile });
  vi.mocked(bookingsApi.ownProvider).mockResolvedValue({ provider: { id: 'p' } as ProviderProfile });
  vi.mocked(bookingsApi.locations).mockResolvedValue([{ id: 'l', city: 'Sydney', district: 'Burwood' } as Location]);
  vi.mocked(supportApi.listAll).mockResolvedValue([]);
  vi.mocked(paymentsApi.all).mockResolvedValue([]);
});
afterEach(async () => { cleanup(); await i18n.changeLanguage('en'); });
function mountNew() {
  return render(<MemoryRouter initialEntries={['/customer/bookings/new?quoteId=q']}><Routes><Route path="/customer/bookings/new" element={<NewBookingPage />} /><Route path="/customer/bookings/:id" element={<p>Saved booking details</p>} /></Routes></MemoryRouter>);
}
function mountDetail(role: 'customer' | 'provider' = 'customer', payment = false) {
  return render(<MemoryRouter initialEntries={[`/${role}/bookings/b1`]}><Routes><Route path={`/${role}/bookings/:id`} element={<BookingDetailPage role={role} payment={payment} />} /></Routes></MemoryRouter>);
}
it('creates a pending booking from a direct quote URL using only allowed fields and prevents duplicate clicks', async () => {
  let resolve!: (value: { booking: Booking }) => void;
  vi.mocked(bookingsApi.create).mockReturnValue(new Promise(r => { resolve = r; }));
  mountNew();
  const button = await screen.findByRole('button', { name: 'Submit Booking' });
  await userEvent.dblClick(button);
  await waitFor(() => expect(bookingsApi.create).toHaveBeenCalledTimes(1));
  expect(bookingsApi.create).toHaveBeenCalledWith({ quoteId: 'q', locationId: 'l', startsAt: new Date(booking.startsAt).toISOString(), endsAt: new Date(booking.endsAt).toISOString() });
  await act(async () => resolve({ booking }));
  expect(await screen.findByText('Saved booking details')).toBeInTheDocument();
});
it.each(['pending', 'rejected', 'withdrawn', 'expired'] as const)('does not allow booking a %s quote', async status => {
  vi.mocked(bookingsApi.quote).mockResolvedValue({ quote: { ...quote, status } }); mountNew();
  await screen.findByText(/Only an accepted quote/);
  expect(screen.queryByRole('button', { name: 'Submit Booking' })).not.toBeInTheDocument();
});
it.each(['closed', 'cancelled'] as const)('blocks a %s request', async status => {
  vi.mocked(bookingsApi.request).mockResolvedValue({ serviceRequest: { ...request, status } }); mountNew();
  await screen.findByText(/Only an accepted quote/); expect(bookingsApi.create).not.toHaveBeenCalled();
});
it('preserves input after an availability failure', async () => {
  vi.mocked(bookingsApi.create).mockRejectedValue(new ApiError('unavailable', 409, 'PROVIDER_UNAVAILABLE', undefined)); mountNew();
  await screen.findByRole('button', { name: 'Submit Booking' });
  fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '2035-01-10T12:00' } });
  fireEvent.change(screen.getByLabelText('End time'), { target: { value: '2035-01-10T13:00' } });
  await userEvent.click(screen.getByRole('button', { name: 'Submit Booking' }));
  await screen.findByText(/provider is unavailable/i);
  expect(screen.getByLabelText('Start time')).toHaveValue('2035-01-10T12:00');
});
it('reconciles an uncertain submission and never automatically submits it again', async () => {
  vi.mocked(bookingsApi.create).mockRejectedValue(new ApiError('offline', null, 'NETWORK_ERROR', undefined)); mountNew();
  await userEvent.click(await screen.findByRole('button', { name: 'Submit Booking' }));
  await screen.findByRole('button', { name: 'Check booking status' });
  expect(screen.getByRole('button', { name: 'Submit Booking' })).toBeDisabled();
  expect(bookingsApi.create).toHaveBeenCalledTimes(1);
  expect(sessionStorage.getItem('workshop-ai.booking-attempt:c:q')).toBe('pending');
});
it('remembers an uncertain attempt after remount', async () => {
  sessionStorage.setItem('workshop-ai.booking-attempt:c:q', 'pending'); mountNew();
  expect(await screen.findByRole('button', { name: 'Check booking status' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Submit Booking' })).toBeDisabled();
});
it('does not rebook a cancelled quote if another booking for that request is completed', async () => {
  vi.mocked(bookingsApi.all).mockResolvedValue([{ ...booking, status: 'cancelled' }, { ...booking, id: 'another-booking', quoteId: 'other', status: 'completed' }]); mountNew();
  expect(await screen.findByRole('link', { name: 'View booking' })).toHaveAttribute('href', '/customer/bookings/another-booking');
  expect(screen.queryByRole('button', { name: 'Submit Booking' })).not.toBeInTheDocument();
});
it('allows a new booking when only cancelled records remain', async () => {
  vi.mocked(bookingsApi.all).mockResolvedValue([{ ...booking, status: 'cancelled' }]); mountNew();
  expect(await screen.findByRole('button', { name: 'Submit Booking' })).toBeEnabled();
});
it('recalculates role-specific totals and paginates only the customers bookings', async () => {
  vi.mocked(bookingsApi.all).mockResolvedValue([...Array.from({ length: 11 }, (_, i) => ({ ...booking, id: `own-${i}` })), { ...booking, id: 'provider-only', customerId: 'other' }]);
  render(<MemoryRouter><BookingsPage role="customer" /></MemoryRouter>);
  await screen.findByText('Page 1 of 2 · 11 bookings');
  expect(screen.queryByText(/provider-only/)).not.toBeInTheDocument();
  expect(screen.getAllByRole('link', { name: 'View booking' })).toHaveLength(10);
  await userEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(screen.getAllByRole('link', { name: 'View booking' })).toHaveLength(1);
});
it('uses the full collection to show nearest upcoming bookings in time order', async () => {
  vi.mocked(bookingsApi.all).mockResolvedValue([{ ...booking, id: 'later', startsAt: '2035-03-01T00:00:00Z', endsAt: '2035-03-01T01:00:00Z' }, { ...booking, id: 'nearer' }]);
  render(<MemoryRouter><UpcomingBookings role="customer" /></MemoryRouter>);
  await screen.findAllByText('Real Provider');
  expect(screen.getAllByRole('link', { name: 'View booking' }).map(l => l.getAttribute('href'))).toEqual(['/customer/bookings/nearer', '/customer/bookings/later']);
});
it('never carries the previous account list into a failed refresh for another account', async () => {
  vi.mocked(bookingsApi.all).mockResolvedValue([booking]);
  const view = render(<MemoryRouter><BookingsPage role="customer" /></MemoryRouter>);
  await screen.findByText('Real Provider');
  auth('other'); vi.mocked(bookingsApi.all).mockRejectedValue(new Error('offline'));
  view.rerender(<MemoryRouter><BookingsPage role="customer" /></MemoryRouter>);
  await screen.findByRole('alert'); expect(screen.queryByText('Real Provider')).not.toBeInTheDocument();
});
it('keeps a booking visible when its historical request is no longer available', async () => {
  auth('provider-user');
  vi.mocked(bookingsApi.all).mockResolvedValue([booking]);
  vi.mocked(bookingsApi.request).mockRejectedValue(new ApiError('gone', 404, 'REQUEST_NOT_FOUND', undefined));
  render(<MemoryRouter><BookingsPage role="provider" /></MemoryRouter>);
  expect(await screen.findByText('Customer')).toBeInTheDocument();
  expect(screen.getByText('Service booking')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});
it('does not automatically refresh bookings when the browser regains focus', async () => {
  vi.mocked(bookingsApi.all).mockResolvedValue([booking]);
  render(<MemoryRouter><BookingsPage role="customer" /></MemoryRouter>);
  await screen.findByText('Real Provider');
  document.dispatchEvent(new Event('visibilitychange'));
  await act(async () => {});
  expect(bookingsApi.all).toHaveBeenCalledTimes(1);
});
it('provider can read and confirm booking without reading the booked request', async () => {
  auth('provider-user'); vi.mocked(bookingsApi.update).mockResolvedValue({ booking: { ...booking, status: 'confirmed' } }); mountDetail('provider');
  await userEvent.click(await screen.findByRole('button', { name: 'Confirm booking' }));
  await userEvent.click(screen.getByRole('button', { name: 'Yes, confirm booking' }));
  await waitFor(() => expect(bookingsApi.update).toHaveBeenCalledWith('b1', 'confirmed'));
  expect(bookingsApi.request).not.toHaveBeenCalled();
});
it('customer sees cancellation but cannot start or confirm a service', async () => {
  mountDetail(); await screen.findByRole('button', { name: 'Cancel booking' });
  expect(screen.queryByRole('button', { name: 'Confirm booking' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Start service' })).not.toBeInTheDocument();
});
it('handles a confirmation conflict without showing success or leaking IDs', async () => {
  auth('provider-user'); vi.mocked(bookingsApi.update).mockRejectedValue(new ApiError('private-id', 409, 'BOOKING_CONFLICT', undefined)); mountDetail('provider');
  await userEvent.click(await screen.findByRole('button', { name: 'Confirm booking' }));
  await userEvent.click(screen.getByRole('button', { name: 'Yes, confirm booking' }));
  await screen.findByText(/This time is no longer available/); expect(screen.queryByText(/private-id/)).not.toBeInTheDocument();
  await waitFor(() => expect(vi.mocked(bookingsApi.get).mock.calls.length).toBeGreaterThan(1));
});
it('payment uses the actual amount and exposes no payment submission', async () => {
  vi.mocked(bookingsApi.get).mockResolvedValue({ booking: { ...booking, status: 'confirmed' } }); mountDetail('customer', true);
  await screen.findByText('Online payments · Coming soon');
  expect(screen.getByText(/180/)).toBeInTheDocument(); expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
});
it('does not expose another customers booking or payment page', async () => {
  auth('unrelated'); mountDetail('customer', true);
  await screen.findByText(/not available in your current workspace/);
  expect(screen.queryByText('Online payments · Coming soon')).not.toBeInTheDocument();
  expect(bookingsApi.quote).not.toHaveBeenCalled();
});
it('retains booking detail when optional quote/request metadata is unavailable', async () => {
  vi.mocked(bookingsApi.request).mockRejectedValue(new ApiError('forbidden', 403, 'FORBIDDEN', undefined)); mountDetail();
  await screen.findByText(/Some additional information/);
  expect(screen.getByRole('button', { name: 'Cancel booking' })).toBeEnabled();
});
it('prefers a complete proposed time and falls back to the request if proposal is incomplete', async () => {
  vi.mocked(bookingsApi.quote).mockResolvedValue({ quote: { ...quote, proposedStartAt: '2035-02-01T00:00:00Z', proposedEndAt: null } });
  mountNew(); await screen.findByRole('button', { name: 'Submit Booking' });
  const value = (screen.getByLabelText('Start time') as HTMLInputElement).value;
  expect(new Date(value).toISOString()).toBe(new Date(booking.startsAt).toISOString());
});
it('uses both proposal times when complete', async () => {
  vi.mocked(bookingsApi.quote).mockResolvedValue({ quote: { ...quote, proposedStartAt: '2035-02-01T00:00:00Z', proposedEndAt: '2035-02-01T02:00:00Z' } });
  mountNew(); await screen.findByRole('button', { name: 'Submit Booking' });
  expect(new Date((screen.getByLabelText('Start time') as HTMLInputElement).value).toISOString()).toBe('2035-02-01T00:00:00.000Z');
});
it.each(['confirmed', 'in_progress', 'completed', 'cancelled'] as const)('provider actions agree with %s status', async status => {
  auth('provider-user'); vi.mocked(bookingsApi.get).mockResolvedValue({ booking: { ...booking, status } });
  vi.mocked(paymentsApi.all).mockResolvedValue(status === 'confirmed' ? [paidRecord] : []); mountDetail('provider');
  await screen.findByRole('heading', { name: 'Manage booking' });
  expect(!!screen.queryByRole('button', { name: 'Start service' })).toBe(status === 'confirmed');
  expect(!!screen.queryByRole('button', { name: 'Complete service' })).toBe(status === 'in_progress');
  expect(!!screen.queryByRole('button', { name: 'Cancel booking' })).toBe(status === 'confirmed');
});
it('distinguishes a failed list load from no bookings and recovers through Try again', async () => {
  vi.mocked(bookingsApi.all).mockRejectedValueOnce(new Error('offline')).mockResolvedValue([booking]);
  render(<MemoryRouter><BookingsPage role="customer" /></MemoryRouter>);
  await screen.findByRole('alert');
  expect(screen.getByRole('alert')).toHaveTextContent('Unable to complete this request. Check your connection and try again.');
  expect(screen.queryByText('No bookings yet')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Refresh bookings' })).not.toBeInTheDocument();
  expect(bookingsApi.all).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByText('Real Provider');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(bookingsApi.all).toHaveBeenCalledTimes(2);
  expect(bookingsApi.all).toHaveBeenLastCalledWith(expect.any(AbortSignal), true);
});
it('finds only the provider side of a mixed dual-role list', async () => {
  auth('provider-user'); vi.mocked(bookingsApi.all).mockResolvedValue([booking, { ...booking, id: 'as-customer', customerId: 'provider-user', providerId: 'another-provider' }]);
  render(<MemoryRouter><BookingsPage role="provider" /></MemoryRouter>); await screen.findByText('Page 1 of 1 · 1 bookings');
  expect(screen.queryByRole('link', { name: 'View booking' })?.getAttribute('href')).not.toBe('/provider/bookings/as-customer');
});
it('does not create if request closes between initial load and submit', async () => {
  mountNew(); await screen.findByRole('button', { name: 'Submit Booking' });
  vi.mocked(bookingsApi.request).mockResolvedValue({ serviceRequest: { ...request, status: 'closed' } });
  await userEvent.click(screen.getByRole('button', { name: 'Submit Booking' }));
  await screen.findByText(/Only an accepted quote/); expect(bookingsApi.create).not.toHaveBeenCalled();
});
it('does not request conversations until the customer asks to contact the provider', async () => {
  mountDetail(); await screen.findByRole('button', { name: 'Find linked conversation' });
  expect(supportApi.listAll).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Find linked conversation' }));
  await waitFor(() => expect(supportApi.listAll).toHaveBeenCalledTimes(1));
});
it('uses a successful status response without immediately rereading the booking or its metadata', async () => {
  auth('provider-user'); vi.mocked(paymentsApi.all).mockResolvedValue([paidRecord]); vi.mocked(bookingsApi.update).mockResolvedValue({ booking: { ...booking, status: 'confirmed' } }); mountDetail('provider');
  await screen.findByText(/Quote description/);
  await userEvent.click(screen.getByRole('button', { name: 'Confirm booking' }));
  await userEvent.click(screen.getByRole('button', { name: 'Yes, confirm booking' }));
  await screen.findByRole('button', { name: 'Start service' });
  expect(bookingsApi.get).toHaveBeenCalledTimes(1);
  expect(bookingsApi.quote).toHaveBeenCalledTimes(1);
  expect(bookingsApi.locations).toHaveBeenCalledTimes(1);
});
it('keeps Start service unavailable until customer payment succeeds', async () => {
  auth('provider-user');
  vi.mocked(bookingsApi.get).mockResolvedValue({ booking: { ...booking, status: 'confirmed' } });
  mountDetail('provider');
  expect(await screen.findByText('Waiting for customer payment. The service can start after payment succeeds.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Start service' })).toBeDisabled();
});
it('offers payment for an unpaid confirmed booking with its real amount', async () => {
  vi.mocked(bookingsApi.get).mockResolvedValue({ booking: { ...booking, status: 'confirmed' } }); mountDetail();
  expect(await screen.findByRole('link', { name: 'Pay now' })).toHaveAttribute('href', '/customer/bookings/b1/payment');
  expect(screen.getByText('Unpaid')).toBeInTheDocument();
  expect(screen.getByText('0 transactions')).toBeInTheDocument();
  expect(screen.getByText(`${formatMinorCurrency(18000, 'AUD')} (AUD)`)).toHaveTextContent('180.00');
  await act(() => i18n.changeLanguage('tr'));
  expect(screen.getByRole('link', { name: 'Şimdi öde' })).toHaveAttribute('href', '/customer/bookings/b1/payment');
  expect(screen.getByText('Ödenmedi')).toBeInTheDocument();
  expect(screen.getByText('0 işlem')).toBeInTheDocument();
});
it('shows payment records instead of a pay link once the booking is paid', async () => {
  vi.mocked(bookingsApi.get).mockResolvedValue({ booking: { ...booking, status: 'confirmed' } });
  vi.mocked(paymentsApi.all).mockResolvedValue([paidRecord, { ...paidRecord, id: 'other-booking-payment', bookingId: 'b2' }]); mountDetail();
  expect(await screen.findByText('1 transaction')).toBeInTheDocument();
  expect(screen.getAllByText('Paid')).toHaveLength(2);
  expect(screen.getByText('Payment Amount')).toBeInTheDocument();
  expect(screen.getAllByText(`${formatMinorCurrency(18000, 'AUD')} (AUD)`)).toHaveLength(3);
  expect(screen.queryByRole('link', { name: 'Pay now' })).not.toBeInTheDocument();
  await act(() => i18n.changeLanguage('tr'));
  expect(screen.getAllByText('Ödendi')).toHaveLength(2);
  expect(screen.getByText('1 işlem')).toBeInTheDocument();
  expect(screen.getByText(/^Ödeme · /)).toBeInTheDocument();
  expect(paymentsApi.all).toHaveBeenCalledTimes(1);
});
it('does not offer payment while payment records are unavailable or the booking is not confirmed', async () => {
  vi.mocked(bookingsApi.get).mockResolvedValue({ booking: { ...booking, status: 'confirmed' } });
  vi.mocked(paymentsApi.all).mockRejectedValue(new Error('offline')); mountDetail();
  expect(await screen.findByText('Temporarily unavailable')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Pay now' })).not.toBeInTheDocument();
  cleanup();
  vi.mocked(bookingsApi.get).mockResolvedValue({ booking }); vi.mocked(paymentsApi.all).mockResolvedValue([]); mountDetail();
  expect(await screen.findByText('Unpaid')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Pay now' })).not.toBeInTheDocument();
});
it('shows booking detail actions and confirmation text in Turkish', async () => {
  await i18n.changeLanguage('tr'); mountDetail();
  await userEvent.click(await screen.findByRole('button', { name: 'Rezervasyonu iptal et' }));
  expect(screen.getByText('Rezervasyon iptal edilsin mi?')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Evet, rezervasyonu iptal et' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Mevcut durumu koru' })).toBeInTheDocument();
  expect(screen.getByText('Konum: Burwood, Sydney')).toBeInTheDocument();
  expect(screen.getByText('Teklif açıklaması: Repair circuit')).toBeInTheDocument();
  expect(bookingsApi.update).not.toHaveBeenCalled();
});
it('shows a visible booking validation message in the newly selected language', async () => {
  mountNew();
  await screen.findByRole('button', { name: 'Submit Booking' });
  fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '2035-01-10T12:00' } });
  fireEvent.change(screen.getByLabelText('End time'), { target: { value: '2035-01-10T11:00' } });
  await userEvent.click(screen.getByRole('button', { name: 'Submit Booking' }));
  expect(await screen.findByText('End time must be later than start time.')).toBeInTheDocument();
  await act(() => i18n.changeLanguage('tr'));
  expect(screen.getByText('Bitiş saati başlangıç saatinden sonra olmalıdır.')).toBeInTheDocument();
  expect(screen.queryByText('End time must be later than start time.')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Bitiş saati')).toHaveAttribute('aria-invalid', 'true');
  expect(screen.getByLabelText('Bitiş saati')).toHaveValue('2035-01-10T11:00');
  expect(bookingsApi.create).not.toHaveBeenCalled();
});
