import { Elements, PaymentElement, useElements, useStripe } from '@stripe/react-stripe-js';
import { loadStripe, type Stripe, type StripeElementLocale } from '@stripe/stripe-js';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthContext';
import { ApiError } from '../api/client';
import { bookingsApi } from '../api/bookings';
import { paymentsApi } from '../api/payments';
import { BookingFacts, BookingFailure, BookingShell } from '../components/bookings/BookingShared';
import type { Booking, CreateStripePaymentResponse, Payment, SyncStripePaymentResponse } from '../types/api';
import { bookingError } from '../utils/booking';
import { celebrate } from '../utils/celebrate';
import { TranslatableError, userMessageText, type UserMessage } from '../utils/errors';

const markerKey = (bookingId: string) => `stripe-payment:${bookingId}`;
function readMarker(bookingId: string) {
  try { return sessionStorage.getItem(markerKey(bookingId)); } catch { return null; }
}
function saveMarker(bookingId: string, paymentId: string) {
  try { sessionStorage.setItem(markerKey(bookingId), paymentId); } catch { /* The backend list remains the recovery fallback. */ }
}
function removeMarker(bookingId: string) {
  try { sessionStorage.removeItem(markerKey(bookingId)); } catch { /* Storage may be unavailable in privacy modes. */ }
}

function stripePaymentError(error: unknown): UserMessage {
  if (error instanceof ApiError) {
    if (error.code === 'PAYMENT_NOT_STARTED') return { key: 'payments.errors.notStarted' };
    if (error.status === null) return { key: 'payments.errors.unreachable' };
    if (error.status === 502) return { key: 'payments.errors.stripeUnreachable' };
    if (error.status === 503) return { key: 'payments.errors.notConfigured' };
    return { error };
  }
  if (error instanceof TranslatableError) return { error };
  return { key: 'payments.errors.prepareFailed' };
}

// Stripe's own error text is written in whatever language Stripe used, so it is never shown.
// Known Stripe codes get a translated message; any other code uses the general failure text.
const STRIPE_ERROR_CODES = [
  'card_declined', 'insufficient_funds', 'lost_card', 'stolen_card', 'expired_card', 'incorrect_cvc',
  'incorrect_number', 'invalid_expiry_month', 'invalid_expiry_year', 'processing_error',
  'authentication_required', 'payment_intent_authentication_failure',
];

function stripeErrorMessage(code: string | null | undefined): UserMessage {
  return code && STRIPE_ERROR_CODES.includes(code) ? { key: `payments.stripeErrors.${code}` } : { key: 'payments.message.failed' };
}

function paymentMessage(payment: Payment, result?: SyncStripePaymentResponse): UserMessage {
  switch (payment.status) {
    case 'succeeded':
      return result?.stripe.card
        ? { key: 'payments.message.succeededCard', values: { brand: result.stripe.card.brand, last4: result.stripe.card.last4 } }
        : { key: 'payments.message.succeeded' };
    case 'failed':
      return stripeErrorMessage(result?.stripe.decline?.code);
    case 'authorized':
      return { key: 'payments.message.authorized' };
    case 'cancelled':
      return { key: 'payments.message.cancelled' };
    default:
      return { key: 'payments.message.processing' };
  }
}

function PaymentResult({ result, onRefresh, refreshing }: { result: SyncStripePaymentResponse; onRefresh: () => void; refreshing: boolean }) {
  const { t } = useTranslation();
  const final = ['succeeded', 'failed', 'cancelled'].includes(result.payment.status);
  const className = result.payment.status === 'succeeded' ? 'success' : result.payment.status === 'failed' || result.payment.status === 'cancelled' ? 'error' : 'booking-placeholder';
  const succeeded = result.payment.status === 'succeeded';
  useEffect(() => { if (succeeded) celebrate(); }, [succeeded]);
  return <section className="booking-card payment-result">
    <h2>{result.payment.status === 'succeeded' ? t('payments.result.complete') : final ? t('payments.result.notCompleted') : t('payments.result.processing')}</h2>
    <p className={className} role="status">{userMessageText(paymentMessage(result.payment, result))}</p>
    {!final && <button type="button" className="secondary-action" disabled={refreshing} onClick={onRefresh}>{refreshing ? t('payments.result.checking') : t('payments.result.refresh')}</button>}
  </section>;
}

function StripePaymentForm({ session, bookingId, onSynced }: { session: CreateStripePaymentResponse; bookingId: string; onSynced: (result: SyncStripePaymentResponse, retryable: boolean) => void }) {
  const { t } = useTranslation();
  const stripe = useStripe();
  const elements = useElements();
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<UserMessage | null>(null);
  const locked = useRef(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!stripe || !elements || locked.current) return;
    locked.current = true;
    setSubmitting(true);
    setMessage(null);
    try {
      const returnUrl = new URL(`/customer/bookings/${bookingId}/payment`, window.location.origin);
      returnUrl.searchParams.set('payment_id', session.payment.id);
      const confirmation = await stripe.confirmPayment({
        elements,
        confirmParams: { return_url: returnUrl.toString() },
        redirect: 'if_required',
      });
      const synced = await paymentsApi.syncStripe(session.payment.id);
      onSynced(synced, synced.payment.status === 'failed' || Boolean(confirmation.error));
      if (synced.payment.status !== 'succeeded') {
        const code = confirmation.error?.decline_code ?? confirmation.error?.code;
        setMessage(confirmation.error ? stripeErrorMessage(code) : paymentMessage(synced.payment, synced));
      }
    } catch (error) {
      try {
        const synced = await paymentsApi.syncStripe(session.payment.id);
        onSynced(synced, synced.payment.status === 'failed');
        setMessage(paymentMessage(synced.payment, synced));
      } catch {
        setMessage(error instanceof ApiError ? { error } : { key: 'payments.form.unconfirmed' });
      }
    } finally {
      locked.current = false;
      setSubmitting(false);
    }
  }

  return <form className="payment-form" onSubmit={(event) => void submit(event)}>
    <PaymentElement />
    {message && <p className="error" role="alert">{userMessageText(message)}</p>}
    <button type="submit" className="primary-action" disabled={!stripe || !elements || submitting || session.payment.status === 'succeeded'}>
      {submitting ? t('payments.form.submitting') : t('payments.form.submit')}
    </button>
    <p className="booking-muted">{t('payments.form.cardNote')}</p>
  </form>;
}

export function StripePaymentPage() {
  const { t, i18n: translation } = useTranslation();
  const { id = '' } = useParams();
  const { user } = useAuth();
  const [booking, setBooking] = useState<Booking>();
  const [session, setSession] = useState<CreateStripePaymentResponse>();
  const [stripePromise, setStripePromise] = useState<Promise<Stripe | null>>();
  const [result, setResult] = useState<SyncStripePaymentResponse>();
  const [retryable, setRetryable] = useState(false);
  const [error, setError] = useState<UserMessage | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const started = useRef(false);

  async function sync(paymentId: string) {
    const synced = await paymentsApi.syncStripe(paymentId);
    if (synced.payment.bookingId !== id || synced.payment.processor !== 'stripe') throw new TranslatableError('payments.errors.wrongBooking');
    setResult(synced);
    setRetryable(false);
    return synced;
  }

  async function refreshStatus() {
    if (!result || refreshing) return;
    setRefreshing(true);
    setError(null);
    try { await sync(result.payment.id); }
    catch (cause) { setError(bookingError(cause)); }
    finally { setRefreshing(false); }
  }

  useEffect(() => {
    if (!id || !user?.id || started.current) return;
    started.current = true;
    const controller = new AbortController();
    void (async () => {
      try {
        const bookingResponse = await bookingsApi.get(id, controller.signal, true);
        if (controller.signal.aborted) return;
        if (bookingResponse.booking.customerId !== user.id) throw new TranslatableError('bookings.detail.notAvailable');
        setBooking(bookingResponse.booking);
        if (bookingResponse.booking.status !== 'confirmed') {
          setError({ key: 'payments.errors.notConfirmed' });
          return;
        }

        const queryPaymentId = new URLSearchParams(window.location.search).get('payment_id');
        const savedPaymentId = readMarker(id);
        const knownPaymentId = queryPaymentId || savedPaymentId;
        if (knownPaymentId) {
          try {
            await sync(knownPaymentId);
            return;
          } catch (cause) {
            const recoverable =
              cause instanceof ApiError
              && (
                cause.status === 404
                || cause.code === 'PAYMENT_NOT_STARTED'
              );

            if (!recoverable) throw cause;

            removeMarker(id);
          }
        }

        const existing = (await paymentsApi.all(controller.signal))
          .filter((payment) =>
            payment.bookingId === id
            && payment.processor === 'stripe'
            && Boolean(payment.externalPaymentId)
          )
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
        if (controller.signal.aborted) return;
        if (existing) {
          saveMarker(id, existing.id);
          await sync(existing.id);
          return;
        }

        const created = await paymentsApi.createStripe(id);
        if (controller.signal.aborted) return;
        saveMarker(id, created.payment.id);
        setSession(created);
        setStripePromise(loadStripe(created.stripe.publishableKey));
      } catch (cause) {
        if (!controller.signal.aborted) setError(stripePaymentError(cause));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [id, user?.id]);

  // A changed locale reaches Stripe through elements.update, so entered card details stay.
  const stripeLocale: StripeElementLocale = translation.language === 'tr' ? 'tr' : 'en';
  const clientSecret = session?.stripe.clientSecret;
  const elementsOptions = useMemo(() => ({ clientSecret, locale: stripeLocale }), [clientSecret, stripeLocale]);

  return <BookingShell title={t('payments.page.title')} role="customer">
    <BookingFailure message={error} retry={() => window.location.reload()} />
    {loading && <p role="status">{t('payments.page.preparing')}</p>}
    {booking && <section className="booking-card"><h2>{t('payments.page.summary')}</h2><BookingFacts booking={booking} /></section>}
    {result && <PaymentResult result={result} onRefresh={() => void refreshStatus()} refreshing={refreshing} />}
    {result && !session && !['succeeded', 'cancelled'].includes(result.payment.status) && <div className="booking-placeholder" role="status"><p>{t('payments.page.recovered')}</p></div>}
    {session && stripePromise && (!result || retryable) && <section className="booking-card"><h2>{t('payments.page.cardPayment')}</h2><Elements stripe={stripePromise} options={elementsOptions}><StripePaymentForm session={session} bookingId={id} onSynced={(synced, canRetry) => { setResult(synced); setRetryable(canRetry); }} /></Elements></section>}
    <p><Link to={`/customer/bookings/${id}`}>{t('bookings.detail.returnToDetails')}</Link></p>
  </BookingShell>;
}
