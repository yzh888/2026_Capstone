import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { loadStripe } from '@stripe/stripe-js';
import { useAuth } from '../auth/AuthContext';
import { bookingsApi } from '../api/bookings';
import { paymentsApi } from '../api/payments';
import { StripePaymentPage } from './StripePaymentPage';
import i18n from '../i18n';
import { formatMinorCurrency } from '../utils/currency';
import type { Booking, CreateStripePaymentResponse, Payment, SyncStripePaymentResponse } from '../types/api';

// Stripe is fully mocked: no Stripe.js is loaded and no network request is made.
vi.mock('@stripe/stripe-js', () => ({ loadStripe: vi.fn() }));
vi.mock('@stripe/react-stripe-js', async (importOriginal) => ({
  ...await importOriginal<typeof import('@stripe/react-stripe-js')>(),
  PaymentElement: () => <label>Card number<input /></label>,
}));
vi.mock('../auth/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../api/bookings', () => ({ bookingsApi: { get: vi.fn() } }));
vi.mock('../api/payments', () => ({ paymentsApi: { all: vi.fn(), createStripe: vi.fn(), syncStripe: vi.fn() } }));

const booking: Booking = { id: 'b1', customerId: 'c', providerId: 'p', quoteId: 'q', serviceRequestId: 'r', serviceId: null, locationId: 'l', startsAt: '2035-01-10T00:00:00Z', endsAt: '2035-01-10T01:00:00Z', agreedPriceMinor: 12345, currency: 'USD', status: 'confirmed', createdAt: '', updatedAt: '' };
const payment: Payment = { id: 'pay1', bookingId: 'b1', payerId: 'c', processor: 'stripe', externalPaymentId: 'pi_1', amountMinor: 12345, currency: 'USD', status: 'pending', paidAt: null, createdAt: '2035-01-01T00:00:00Z', updatedAt: '' };
const session: CreateStripePaymentResponse = { payment, stripe: { paymentIntentId: 'pi_1', status: 'requires_payment_method', clientSecret: 'cs_test', publishableKey: 'pk_test' } };
function synced(status: Payment['status'], stripe: Partial<SyncStripePaymentResponse['stripe']> = {}): SyncStripePaymentResponse {
  return { payment: { ...payment, status }, stripe: { paymentIntentId: 'pi_1', status, ...stripe } };
}

const elements = { update: vi.fn() };
const stripe = { elements: vi.fn(() => elements), createToken: vi.fn(), createPaymentMethod: vi.fn(), confirmCardPayment: vi.fn(), confirmPayment: vi.fn() };

function auth(id = 'c') { vi.mocked(useAuth).mockReturnValue({ user: { id, roles: ['customer'] } } as ReturnType<typeof useAuth>); }
function mount() {
  return render(<MemoryRouter initialEntries={['/customer/bookings/b1/payment']}><Routes><Route path="/customer/bookings/:id/payment" element={<StripePaymentPage />} /></Routes></MemoryRouter>);
}

beforeEach(() => {
  vi.resetAllMocks(); sessionStorage.clear(); auth();
  stripe.elements.mockReturnValue(elements);
  vi.mocked(loadStripe).mockResolvedValue(stripe as never);
  vi.mocked(bookingsApi.get).mockResolvedValue({ booking });
  vi.mocked(paymentsApi.all).mockResolvedValue([]);
  vi.mocked(paymentsApi.createStripe).mockResolvedValue(session);
});
afterEach(async () => { cleanup(); await i18n.changeLanguage('en'); });

it('shows the payment page in English with the booking amount and currency', async () => {
  mount();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Pay securely' })).toBeEnabled());
  expect(screen.getByRole('heading', { name: 'Secure payment' })).toBeInTheDocument();
  expect(screen.getByText('Booking summary')).toBeInTheDocument();
  expect(screen.getByText(`${formatMinorCurrency(12345, 'USD')} (USD)`)).toHaveTextContent('123.45');
  expect(screen.getByText('Card details are sent directly to Stripe and never pass through WorkShop AI.')).toBeInTheDocument();
  expect(paymentsApi.createStripe).toHaveBeenCalledWith('b1');
  expect(loadStripe).toHaveBeenCalledWith('pk_test');
  expect(stripe.elements).toHaveBeenCalledWith({ clientSecret: 'cs_test', locale: 'en' });
});

it('shows the payment page in Turkish and gives Stripe the Turkish locale', async () => {
  await i18n.changeLanguage('tr');
  mount();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Güvenle öde' })).toBeEnabled());
  expect(screen.getByRole('heading', { name: 'Güvenli ödeme' })).toBeInTheDocument();
  expect(screen.getByText('Rezervasyon özeti')).toBeInTheDocument();
  expect(screen.getByText(`${formatMinorCurrency(12345, 'USD')} (USD)`)).toHaveTextContent('123,45');
  expect(screen.getByRole('link', { name: 'Rezervasyon ayrıntılarına dön' })).toHaveAttribute('href', '/customer/bookings/b1');
  expect(stripe.elements).toHaveBeenCalledWith({ clientSecret: 'cs_test', locale: 'tr' });
});

it('lets only the booking customer pay', async () => {
  auth('someone-else');
  mount();
  expect(await screen.findByText('This booking is not available in your current workspace.')).toBeInTheDocument();
  await act(() => i18n.changeLanguage('tr'));
  expect(screen.getByText('Bu rezervasyon mevcut çalışma alanınızda kullanılamıyor.')).toBeInTheDocument();
  expect(paymentsApi.all).not.toHaveBeenCalled();
  expect(paymentsApi.createStripe).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Güvenle öde' })).not.toBeInTheDocument();
});

it('explains that only confirmed bookings can be paid, in the current language', async () => {
  vi.mocked(bookingsApi.get).mockResolvedValue({ booking: { ...booking, status: 'pending' } });
  mount();
  expect(await screen.findByText('Payment is only available for confirmed bookings.')).toBeInTheDocument();
  await act(() => i18n.changeLanguage('tr'));
  expect(screen.getByText('Ödeme yalnızca onaylanmış rezervasyonlar için kullanılabilir.')).toBeInTheDocument();
  expect(paymentsApi.createStripe).not.toHaveBeenCalled();
  expect(loadStripe).not.toHaveBeenCalled();
});

it('shows a translated message when the backend cannot reach Stripe', async () => {
  const { ApiError } = await import('../api/client');
  vi.mocked(paymentsApi.createStripe).mockRejectedValue(new ApiError('bad gateway', 502, 'HTTP_ERROR', undefined));
  mount();
  expect(await screen.findByText('The backend could not connect to Stripe.')).toBeInTheDocument();
  await act(() => i18n.changeLanguage('tr'));
  expect(screen.getByText("Sunucu Stripe'a bağlanamadı.")).toBeInTheDocument();
  expect(paymentsApi.createStripe).toHaveBeenCalledTimes(1);
});

it('confirms only once when the pay button is clicked twice', async () => {
  let finish!: (value: object) => void;
  stripe.confirmPayment.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
  vi.mocked(paymentsApi.syncStripe).mockResolvedValue(synced('succeeded', { card: { brand: 'visa', last4: '4242', expMonth: 1, expYear: 2040 } }));
  mount();
  await userEvent.dblClick(await screen.findByRole('button', { name: 'Pay securely' }));
  expect(await screen.findByRole('button', { name: 'Confirming payment…' })).toBeDisabled();
  await act(async () => finish({}));
  expect(await screen.findByText('Payment successful. Paid with visa •••• 4242.')).toBeInTheDocument();
  expect(stripe.confirmPayment).toHaveBeenCalledTimes(1);
  expect(paymentsApi.syncStripe).toHaveBeenCalledTimes(1);
  expect(paymentsApi.createStripe).toHaveBeenCalledTimes(1);
});

it('switches a visible success message to Turkish without confirming or syncing again', async () => {
  stripe.confirmPayment.mockResolvedValue({});
  vi.mocked(paymentsApi.syncStripe).mockResolvedValue(synced('succeeded', { card: { brand: 'visa', last4: '4242', expMonth: 1, expYear: 2040 } }));
  mount();
  await userEvent.click(await screen.findByRole('button', { name: 'Pay securely' }));
  expect(await screen.findByText('Payment successful. Paid with visa •••• 4242.')).toBeInTheDocument();

  await act(() => i18n.changeLanguage('tr'));

  expect(screen.getByText('Ödeme başarılı. visa •••• 4242 ile ödendi.')).toBeInTheDocument();
  expect(stripe.confirmPayment).toHaveBeenCalledTimes(1);
  expect(paymentsApi.syncStripe).toHaveBeenCalledTimes(1);
  expect(paymentsApi.createStripe).toHaveBeenCalledTimes(1);
});

it('recovers a pending result by refreshing the payment status', async () => {
  stripe.confirmPayment.mockResolvedValue({});
  vi.mocked(paymentsApi.syncStripe).mockResolvedValueOnce(synced('pending')).mockResolvedValueOnce(synced('succeeded'));
  mount();
  await userEvent.click(await screen.findByRole('button', { name: 'Pay securely' }));
  expect(await screen.findByRole('heading', { name: 'Payment processing' })).toBeInTheDocument();
  await act(() => i18n.changeLanguage('tr'));
  expect(screen.getByRole('heading', { name: 'Ödeme işleniyor' })).toBeInTheDocument();
  expect(screen.getAllByText('Ödeme hâlâ işleniyor. Başka bir işlem yapmadan önce durumu yenileyin.').length).toBeGreaterThan(0);
  await userEvent.click(screen.getByRole('button', { name: 'Ödeme durumunu yenile' }));
  expect(await screen.findByRole('heading', { name: 'Ödeme tamamlandı' })).toBeInTheDocument();
  expect(paymentsApi.syncStripe).toHaveBeenNthCalledWith(2, 'pay1');
  expect(stripe.confirmPayment).toHaveBeenCalledTimes(1);
  expect(paymentsApi.createStripe).toHaveBeenCalledTimes(1);
});

it('recovers a saved payment after a reload without starting a new one', async () => {
  sessionStorage.setItem('stripe-payment:b1', 'pay1');
  vi.mocked(paymentsApi.syncStripe).mockResolvedValue(synced('failed', { decline: { code: 'card_declined', message: 'Your card was declined.' } }));
  mount();
  expect(await screen.findByRole('heading', { name: 'Payment not completed' })).toBeInTheDocument();
  expect(screen.getByText('Your card was declined.')).toBeInTheDocument();
  expect(screen.getByText(/This existing payment was recovered/)).toBeInTheDocument();
  await act(() => i18n.changeLanguage('tr'));
  expect(screen.getByText('Kartınız reddedildi.')).toBeInTheDocument();
  expect(screen.getByText(/Bu mevcut ödeme/)).toBeInTheDocument();
  expect(paymentsApi.syncStripe).toHaveBeenCalledWith('pay1');
  expect(paymentsApi.createStripe).not.toHaveBeenCalled();
});

it('updates a visible failure and the Stripe locale on a language switch without repeating the payment', async () => {
  stripe.confirmPayment.mockResolvedValue({ error: { type: 'card_error', code: 'card_declined', message: 'Your card was declined.' } });
  vi.mocked(paymentsApi.syncStripe).mockResolvedValue(synced('failed', { decline: { code: 'card_declined', message: 'Your card was declined.' } }));
  mount();
  await userEvent.type(await screen.findByLabelText('Card number'), '4242');
  await userEvent.click(screen.getByRole('button', { name: 'Pay securely' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Your card was declined.');

  await act(() => i18n.changeLanguage('tr'));
  expect(screen.getByRole('alert')).toHaveTextContent('Kartınız reddedildi.');
  expect(screen.queryByText('Your card was declined.')).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Ödeme tamamlanmadı' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Güvenle öde' })).toBeEnabled();
  expect(screen.getByLabelText('Card number')).toHaveValue('4242');

  await waitFor(() => expect(elements.update).toHaveBeenCalledWith({ locale: 'tr' }));
  expect(stripe.elements).toHaveBeenCalledTimes(1);
  expect(loadStripe).toHaveBeenCalledTimes(1);
  expect(paymentsApi.createStripe).toHaveBeenCalledTimes(1);
  expect(stripe.confirmPayment).toHaveBeenCalledTimes(1);
  expect(paymentsApi.syncStripe).toHaveBeenCalledTimes(1);
});

it('shows a Stripe error in the language chosen while the status check was still pending', async () => {
  await i18n.changeLanguage('tr');
  // Stripe answers in Turkish because the card form was opened in Turkish.
  stripe.confirmPayment.mockResolvedValue({ error: { type: 'card_error', code: 'card_declined', message: 'Kartınız reddedildi.' } });
  let finishSync!: (value: SyncStripePaymentResponse) => void;
  vi.mocked(paymentsApi.syncStripe).mockReturnValue(new Promise((resolve) => { finishSync = resolve; }));
  mount();
  await userEvent.click(await screen.findByRole('button', { name: 'Güvenle öde' }));
  await waitFor(() => expect(paymentsApi.syncStripe).toHaveBeenCalledTimes(1));

  await act(() => i18n.changeLanguage('en'));
  await act(async () => finishSync(synced('failed', { decline: { code: 'card_declined', message: 'Kartınız reddedildi.' } })));

  expect(await screen.findByRole('alert')).toHaveTextContent('Your card was declined.');
  expect(screen.queryByText('Kartınız reddedildi.')).not.toBeInTheDocument();
  expect(paymentsApi.createStripe).toHaveBeenCalledTimes(1);
  expect(stripe.confirmPayment).toHaveBeenCalledTimes(1);
  expect(paymentsApi.syncStripe).toHaveBeenCalledTimes(1);
});

it('uses the general failure message for an unknown Stripe error code', async () => {
  stripe.confirmPayment.mockResolvedValue({ error: { type: 'card_error', code: 'some_new_code', message: 'Something new.' } });
  vi.mocked(paymentsApi.syncStripe).mockResolvedValue(synced('failed'));
  mount();
  await userEvent.click(await screen.findByRole('button', { name: 'Pay securely' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Payment failed. Check the card details and try again.');
  await act(() => i18n.changeLanguage('tr'));
  expect(screen.getByRole('alert')).toHaveTextContent('Ödeme başarısız oldu. Kart bilgilerini kontrol edip tekrar deneyin.');
});
