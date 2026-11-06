import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RefundPage } from './RefundPage';
import { useAuth } from '../auth/AuthContext';
import { bookingsApi } from '../api/bookings';
import { paymentsApi } from '../api/payments';
import { ApiError } from '../api/client';
import type { Booking, Payment, RefundResponse } from '../types/api';
import i18n from '../i18n';

vi.mock('../auth/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../api/bookings', () => ({ bookingsApi: { get: vi.fn(), update: vi.fn() } }));
vi.mock('../api/payments', () => ({ paymentsApi: { all: vi.fn(), refundStripe: vi.fn() } }));
const booking = { id: 'b', customerId: 'u', status: 'confirmed', quoteId: 'q', serviceRequestId: 'r', agreedPriceMinor: 12500, currency: 'AUD', startsAt: '2035-01-01T00:00:00Z', endsAt: '2035-01-01T01:00:00Z' } as Booking;
const payment = { id: 'p', bookingId: 'b', processor: 'stripe', externalPaymentId: 'pi_1', amountMinor: 12500, currency: 'AUD', status: 'succeeded', createdAt: '2026-01-01T00:00:00Z' } as Payment;
const response: RefundResponse = { payment: { ...payment, status: 'refunded' }, refund: { id: 're_1', status: 'pending', amountMinor: 12500, currency: 'AUD', reason: 'duplicate' } };
beforeEach(async () => {
  vi.resetAllMocks(); await i18n.changeLanguage('en');
  vi.mocked(useAuth).mockReturnValue({ user: { id: 'u' } } as ReturnType<typeof useAuth>);
  vi.mocked(bookingsApi.get).mockResolvedValue({ booking });
  vi.mocked(bookingsApi.update).mockResolvedValue({ booking: { ...booking, status: 'cancelled' } });
  vi.mocked(paymentsApi.all).mockResolvedValue([payment]);
  vi.mocked(paymentsApi.refundStripe).mockResolvedValue(response);
});
afterEach(cleanup);
function mount(step = '') {
  render(<MemoryRouter initialEntries={[`/customer/bookings/b/refund${step}`]}><Routes><Route path="/customer/bookings/:id/refund/:step?" element={<RefundPage />} /></Routes></MemoryRouter>);
}
async function review() {
  fireEvent.change(await screen.findByLabelText('Refund reason'), { target: { value: 'duplicate' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review refund' }));
  return screen.findByRole('button', { name: 'Confirm cancellation and refund' });
}
it('preserves the reason on confirmation and locks duplicate submission until the response arrives', async () => {
  let finish!: (r: RefundResponse) => void;
  vi.mocked(paymentsApi.refundStripe).mockReturnValue(new Promise(resolve => { finish = resolve; }));
  mount(); const confirm = await review();
  expect(screen.getByText('Duplicate payment')).toBeInTheDocument();
  fireEvent.click(confirm); fireEvent.click(confirm);
  await waitFor(() => expect(paymentsApi.refundStripe).toHaveBeenCalledTimes(1));
  expect(bookingsApi.update).toHaveBeenCalledWith('b', 'cancelled');
  expect(paymentsApi.refundStripe).toHaveBeenCalledWith('p', 'duplicate');
  await act(async () => finish(response));
  expect(await screen.findByText(/reports it as pending/)).toBeInTheDocument();
  expect(screen.getByText('re_1')).toBeInTheDocument();
});
it('does not refund when cancellation fails and offers no retry for a business rejection', async () => {
  vi.mocked(bookingsApi.update).mockRejectedValue(new ApiError('Cancellation window passed.', 409, 'CANCELLATION_WINDOW_PASSED', undefined));
  mount(); fireEvent.click(await review());
  expect(await screen.findByText('Cancellation window passed.')).toBeInTheDocument();
  expect(paymentsApi.refundStripe).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Check and retry' })).not.toBeInTheDocument();
});
it('recovers an already refunded payment after a lost response without posting another refund', async () => {
  vi.mocked(paymentsApi.refundStripe).mockRejectedValue(new ApiError('Connection lost.', null, 'NETWORK_ERROR', undefined));
  mount(); fireEvent.click(await review());
  const retry = await screen.findByRole('button', { name: 'Check and retry' });
  expect(screen.getByText(/The booking is cancelled/)).toBeInTheDocument();
  vi.mocked(paymentsApi.all).mockResolvedValue([{ ...payment, status: 'refunded' }]);
  vi.mocked(bookingsApi.get).mockResolvedValue({ booking: { ...booking, status: 'cancelled' } });
  fireEvent.click(retry);
  expect(await screen.findByText('Refund recorded')).toBeInTheDocument();
  expect(paymentsApi.refundStripe).toHaveBeenCalledTimes(1);
});
it('recovers PAYMENT_ALREADY_REFUNDED and switches the saved status language without another mutation', async () => {
  vi.mocked(bookingsApi.get)
    .mockResolvedValueOnce({ booking })
    .mockResolvedValueOnce({ booking })
    .mockResolvedValue({ booking: { ...booking, status: 'cancelled' } });
  vi.mocked(paymentsApi.all)
    .mockResolvedValueOnce([payment])
    .mockResolvedValueOnce([payment])
    .mockResolvedValue([{ ...payment, status: 'refunded' }]);
  vi.mocked(paymentsApi.refundStripe).mockRejectedValue(new ApiError('This payment has already been refunded.', 409, 'PAYMENT_ALREADY_REFUNDED', undefined));
  mount(); fireEvent.click(await review());

  expect(await screen.findByRole('heading', { name: 'Refund recorded' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Refund status' })).toBeInTheDocument();
  expect(screen.getByText('Duplicate payment')).toBeInTheDocument();
  expect(screen.getByText('Refund amount').nextElementSibling).toHaveTextContent('A$125.00');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(bookingsApi.get).toHaveBeenCalledTimes(3);
  expect(paymentsApi.all).toHaveBeenCalledTimes(3);

  await act(() => i18n.changeLanguage('tr'));
  expect(screen.getByRole('heading', { name: 'İade kaydedildi' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'İade durumu' })).toBeInTheDocument();
  expect(screen.getByText('Yinelenen ödeme')).toBeInTheDocument();
  expect(screen.getByText('İade tutarı').nextElementSibling).toHaveTextContent('AU$125,00');
  expect(screen.queryByRole('button', { name: 'Kontrol et ve tekrar dene' })).not.toBeInTheDocument();

  await act(() => i18n.changeLanguage('en'));
  expect(screen.getByRole('heading', { name: 'Refund recorded' })).toBeInTheDocument();
  expect(screen.getByText('Duplicate payment')).toBeInTheDocument();
  expect(screen.getByText('Refund amount').nextElementSibling).toHaveTextContent('A$125.00');
  expect(bookingsApi.get).toHaveBeenCalledTimes(3);
  expect(paymentsApi.all).toHaveBeenCalledTimes(3);
  expect(vi.mocked(bookingsApi.update).mock.calls).toEqual([['b', 'cancelled']]);
  expect(vi.mocked(paymentsApi.refundStripe).mock.calls).toEqual([['p', 'duplicate']]);
});

it('restores only backend-known status on direct navigation and exposes no invented timestamp', async () => {
  vi.mocked(paymentsApi.all).mockResolvedValue([{ ...payment, status: 'refunded' }]);
  mount('/status');
  expect(await screen.findByText('Refund recorded')).toBeInTheDocument();
  expect(screen.getByText('Application time').nextElementSibling).toHaveTextContent('Not provided by the backend');
  expect(screen.getByText(/does not confirm whether funds have arrived/)).toBeInTheDocument();
});
it('blocks access to another customer booking', async () => {
  vi.mocked(bookingsApi.get).mockResolvedValue({ booking: { ...booking, customerId: 'someone-else' } });
  mount(); expect(await screen.findByText('Booking not available.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Review refund' })).not.toBeInTheDocument();
});

it('returns to edit without losing the chosen reason or sending a request', async () => {
  mount(); await review();
  fireEvent.click(screen.getByRole('button', { name: 'Return to edit' }));
  expect(await screen.findByLabelText('Refund reason')).toHaveValue('duplicate');
  expect(bookingsApi.update).not.toHaveBeenCalled();
  expect(paymentsApi.refundStripe).not.toHaveBeenCalled();
});

it('does not cancel an already cancelled booking again', async () => {
  vi.mocked(bookingsApi.get).mockResolvedValue({ booking: { ...booking, status: 'cancelled' } });
  mount(); fireEvent.click(await review());
  expect(await screen.findByText('Refund recorded')).toBeInTheDocument();
  expect(bookingsApi.update).not.toHaveBeenCalled();
  expect(paymentsApi.refundStripe).toHaveBeenCalledTimes(1);
});

it('provides a return path without retry for unavailable payment configuration', async () => {
  vi.mocked(paymentsApi.refundStripe).mockRejectedValue(new ApiError('An unexpected error occurred.', 503, 'INTERNAL_SERVER_ERROR', undefined));
  mount(); fireEvent.click(await review());
  expect(await screen.findByText('An unexpected error occurred.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Check and retry' })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Back to booking details' })).toHaveAttribute('href', '/customer/bookings/b');
});

it.each([
  ['PAYMENT_NOT_REFUNDABLE', 409, 'This payment cannot be refunded.', 'Bu ödeme iade edilemez.'],
  ['BOOKING_NOT_CANCELLED', 409, 'Cancel the booking before refunding its payment.', 'Ödemeyi iade etmeden önce rezervasyonu iptal edin.'],
  ['REFUND_FAILED', 502, 'The payment provider could not complete the refund.', 'Ödeme sağlayıcısı iadeyi tamamlayamadı.'],
] as const)('updates the %s message on language changes without submitting again', async (code, status, message, translated) => {
  vi.mocked(paymentsApi.refundStripe).mockRejectedValue(new ApiError(message, status, code, undefined));
  mount(); fireEvent.click(await review());
  expect(await screen.findByText(message)).toBeInTheDocument();
  expect(screen.getByText('Duplicate payment')).toBeInTheDocument();
  const reads = [vi.mocked(bookingsApi.get).mock.calls.length, vi.mocked(paymentsApi.all).mock.calls.length];
  await act(async () => { await i18n.changeLanguage('tr'); });
  expect(screen.getByText(translated)).toBeInTheDocument();
  expect(screen.getByText('Yinelenen ödeme')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'İade doğrulanamadı' })).toBeInTheDocument();
  await act(async () => { await i18n.changeLanguage('en'); });
  expect(screen.getByText(message)).toBeInTheDocument();
  expect(screen.getByText('Duplicate payment')).toBeInTheDocument();
  expect(bookingsApi.get).toHaveBeenCalledTimes(reads[0]);
  expect(paymentsApi.all).toHaveBeenCalledTimes(reads[1]);
  expect(bookingsApi.update).toHaveBeenCalledTimes(1);
  expect(bookingsApi.update).toHaveBeenCalledWith('b', 'cancelled');
  expect(paymentsApi.refundStripe).toHaveBeenCalledTimes(1);
  expect(paymentsApi.refundStripe).toHaveBeenCalledWith('p', 'duplicate');
});
