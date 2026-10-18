import { Elements, PaymentElement, useElements, useStripe } from '@stripe/react-stripe-js';
import { loadStripe, type Stripe } from '@stripe/stripe-js';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { ApiError } from '../api/client';
import { bookingsApi } from '../api/bookings';
import { paymentsApi } from '../api/payments';
import { BookingFacts, BookingFailure, BookingShell } from '../components/bookings/BookingShared';
import type { Booking, CreateStripePaymentResponse, Payment, SyncStripePaymentResponse } from '../types/api';
import { bookingError } from '../utils/booking';
import type { UserMessage } from '../utils/errors';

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

function stripePaymentError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.code === 'PAYMENT_NOT_STARTED') {
      return 'The previous payment was not created successfully. Start a new payment.';
    }

    if (error.status === null) {
      return 'Cannot reach the backend payment service.';
    }

    if (error.status === 502) {
      return 'The backend could not connect to Stripe.';
    }

    if (error.status === 503) {
      return 'Stripe Sandbox configuration has not been loaded by the backend.';
    }

    return error.message;
  }

  return 'Unable to prepare the Stripe payment.';
}

function paymentMessage(payment: Payment, result?: SyncStripePaymentResponse) {
  switch (payment.status) {
    case 'succeeded':
      return result?.stripe.card
        ? `Payment successful. Paid with ${result.stripe.card.brand} •••• ${result.stripe.card.last4}.`
        : 'Payment successful.';
    case 'failed':
      return result?.stripe.decline?.message || 'Payment failed. Check the card details and try again.';
    case 'authorized':
      return 'Payment is authorized and is still being finalized.';
    case 'cancelled':
      return 'Payment was cancelled.';
    default:
      return 'Payment is still processing. Refresh the status before taking any further action.';
  }
}

function PaymentResult({ result, onRefresh, refreshing }: { result: SyncStripePaymentResponse; onRefresh: () => void; refreshing: boolean }) {
  const final = ['succeeded', 'failed', 'cancelled'].includes(result.payment.status);
  const className = result.payment.status === 'succeeded' ? 'success' : result.payment.status === 'failed' || result.payment.status === 'cancelled' ? 'error' : 'booking-placeholder';
  return <section className="booking-card payment-result">
    <h2>{result.payment.status === 'succeeded' ? 'Payment complete' : final ? 'Payment not completed' : 'Payment processing'}</h2>
    <p className={className} role="status">{paymentMessage(result.payment, result)}</p>
    {!final && <button type="button" className="secondary-action" disabled={refreshing} onClick={onRefresh}>{refreshing ? 'Checking…' : 'Refresh payment status'}</button>}
  </section>;
}

function StripePaymentForm({ session, bookingId, onSynced }: { session: CreateStripePaymentResponse; bookingId: string; onSynced: (result: SyncStripePaymentResponse, retryable: boolean) => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState('');
  const locked = useRef(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!stripe || !elements || locked.current) return;
    locked.current = true;
    setSubmitting(true);
    setMessage('');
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
        setMessage(confirmation.error?.message || paymentMessage(synced.payment, synced));
      }
    } catch (error) {
      try {
        const synced = await paymentsApi.syncStripe(session.payment.id);
        onSynced(synced, synced.payment.status === 'failed');
        setMessage(paymentMessage(synced.payment, synced));
      } catch {
        setMessage(error instanceof Error ? error.message : 'Payment status could not be confirmed. Refresh before trying again.');
      }
    } finally {
      locked.current = false;
      setSubmitting(false);
    }
  }

  return <form className="payment-form" onSubmit={(event) => void submit(event)}>
    <PaymentElement />
    {message && <p className="error" role="alert">{message}</p>}
    <button type="submit" className="primary-action" disabled={!stripe || !elements || submitting || session.payment.status === 'succeeded'}>
      {submitting ? 'Confirming payment…' : 'Pay securely'}
    </button>
    <p className="booking-muted">Card details are sent directly to Stripe and never pass through WorkShop AI.</p>
  </form>;
}

export function StripePaymentPage() {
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
    if (synced.payment.bookingId !== id || synced.payment.processor !== 'stripe') throw new Error('The saved payment does not belong to this booking.');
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
        if (bookingResponse.booking.customerId !== user.id) throw new Error('This booking is not available in your current workspace.');
        setBooking(bookingResponse.booking);
        if (bookingResponse.booking.status !== 'confirmed') {
          setError({ error: new Error('Payment is only available for confirmed bookings.') });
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
        if (!controller.signal.aborted) setError({ error: new Error(stripePaymentError(cause)) });
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [id, user?.id]);

  return <BookingShell title="Secure payment" role="customer">
    <BookingFailure message={error} retry={() => window.location.reload()} />
    {loading && <p role="status">Preparing secure payment…</p>}
    {booking && <section className="booking-card"><h2>Booking summary</h2><BookingFacts booking={booking} /></section>}
    {result && <PaymentResult result={result} onRefresh={() => void refreshStatus()} refreshing={refreshing} />}
    {result && !session && !['succeeded', 'cancelled'].includes(result.payment.status) && <div className="booking-placeholder" role="status"><p>This existing payment was recovered after the secure card session ended. Its status can be checked safely, but the card form cannot be restored because the Stripe client secret is not stored.</p></div>}
    {session && stripePromise && (!result || retryable) && <section className="booking-card"><h2>Card payment</h2><Elements stripe={stripePromise} options={{ clientSecret: session.stripe.clientSecret }}><StripePaymentForm session={session} bookingId={id} onSynced={(synced, canRetry) => { setResult(synced); setRetryable(canRetry); }} /></Elements></section>}
    <p><Link to={`/customer/bookings/${id}`}>Return to booking details</Link></p>
  </BookingShell>;
}
