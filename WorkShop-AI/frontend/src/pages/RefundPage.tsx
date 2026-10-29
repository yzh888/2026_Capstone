import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthContext';
import { ApiError } from '../api/client';
import { bookingsApi } from '../api/bookings';
import { paymentsApi } from '../api/payments';
import { BookingFacts, BookingShell } from '../components/bookings/BookingShared';
import type { Booking, Payment, RefundReason, RefundResponse } from '../types/api';
import { formatMinorCurrency } from '../utils/currency';
import { messageForError } from '../utils/errors';
import './refund.css';

export const refundReasons: RefundReason[] = ['requested_by_customer', 'duplicate', 'fraudulent'];
export function refundablePayment(items: Payment[], bookingId: string) {
  return items.filter(p => p.bookingId === bookingId && p.processor === 'stripe' && ['succeeded', 'refunded'].includes(p.status))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
}
export function canRetryRefund(error: unknown) {
  return error instanceof ApiError && (error.code === 'NETWORK_ERROR' || error.status === 429 || error.status === 502 || error.status === 504 || error.status === 500);
}

export function RefundPage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  return <RefundFlow key={`${user?.id}:${id}`} id={id} userId={user?.id || ''} />;
}

function RefundFlow({ id, userId }: { id: string; userId: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { step } = useParams();
  const base = `/customer/bookings/${encodeURIComponent(id)}/refund`;
  const details = `/customer/bookings/${encodeURIComponent(id)}`;
  const [booking, setBooking] = useState<Booking>();
  const [payment, setPayment] = useState<Payment>();
  const [reason, setReason] = useState<RefundReason | ''>('');
  const [result, setResult] = useState<RefundResponse>();
  const [error, setError] = useState<unknown>();
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retryWaiting, setRetryWaiting] = useState(false);
  const [revision, setRevision] = useState(0);
  const locked = useRef(false);
  const alive = useRef(true);
  const retryAt = useRef(0);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    if (!retryWaiting) return;
    const timer = window.setTimeout(() => setRetryWaiting(false), Math.max(0, retryAt.current - Date.now()));
    return () => window.clearTimeout(timer);
  }, [retryWaiting]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setLoadFailed(false); setError(undefined);
    Promise.all([bookingsApi.get(id, controller.signal, true), paymentsApi.all(controller.signal)])
      .then(([b, items]) => {
        if (controller.signal.aborted) return;
        if (b.booking.customerId !== userId) throw new ApiError('Booking not available.', 404, 'BOOKING_NOT_FOUND', undefined);
        setBooking(b.booking); setPayment(refundablePayment(items, id));
      }).catch(e => { if (!controller.signal.aborted) { setError(e); setLoadFailed(true); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [id, userId, revision]);

  async function submit() {
    if (locked.current || !booking || !payment || !reason || loading || loadFailed) return;
    if (Date.now() < retryAt.current) return;
    locked.current = true; setBusy(true); setError(undefined);
    const controller = new AbortController();
    try {
      // Recover uncertain outcomes before sending another mutation. The server
      // remains responsible for eligibility, cancellation rules and idempotency.
      const [b, items] = await Promise.all([bookingsApi.get(id, controller.signal, true), paymentsApi.all(controller.signal)]);
      if (!alive.current) return;
      if (b.booking.customerId !== userId) throw new ApiError('Booking not available.', 404, 'BOOKING_NOT_FOUND', undefined);
      const latest = items.find(p => p.id === payment.id && p.bookingId === id && p.processor === 'stripe');
      setBooking(b.booking);
      if (latest?.status === 'refunded') { setPayment(latest); navigate(`${base}/status`, { replace: true }); return; }
      if (!latest || latest.status !== 'succeeded') throw new ApiError('This payment cannot be refunded.', 409, 'PAYMENT_NOT_REFUNDABLE', undefined);
      if (b.booking.status !== 'cancelled') {
        const cancelled = await bookingsApi.update(id, 'cancelled');
        if (!alive.current) return;
        setBooking(cancelled.booking);
      }
      const response = await paymentsApi.refundStripe(latest.id, reason);
      if (!alive.current) return;
      setResult(response); setPayment(response.payment);
      navigate(`${base}/status`, { replace: true });
    } catch (e) {
      if (!alive.current) return;
      if (e instanceof ApiError && e.code === 'PAYMENT_ALREADY_REFUNDED') {
        setRevision(n => n + 1); navigate(`${base}/status`, { replace: true });
      } else {
        retryAt.current = Date.now() + (e instanceof ApiError ? e.retryAfterMs : 0);
        setRetryWaiting(retryAt.current > Date.now());
        setError(e); navigate(`${base}/failure`, { replace: true });
      }
    } finally { locked.current = false; if (alive.current) setBusy(false); }
  }

  const refunded = payment?.status === 'refunded';
  const eligible = !!payment && payment.status === 'succeeded' && !!payment.externalPaymentId && !!booking && ['confirmed', 'cancelled'].includes(booking.status);
  const status = step === 'status' || refunded;
  const confirmation = step === 'confirmation' && !!reason && !status;
  const failure = step === 'failure' && !status;
  const title = status ? t('refund.statusTitle') : failure ? t('refund.failureTitle') : confirmation ? t('refund.confirmTitle') : t('refund.requestTitle');
  return <BookingShell role="customer" title={title}>
    <div className="refund-flow" aria-busy={busy || loading}>
      {loading && <p role="status">{t('refund.loading')}</p>}
      {error != null && <div className="error" role="alert"><p>{messageForError(error)}</p><p>{t('refund.uncertain')}</p></div>}
      {!loading && !loadFailed && booking && <>
        <section className="booking-card"><BookingFacts booking={booking} />
          <dl className="refund-facts"><div><dt>{t('refund.amount')}</dt><dd>{payment ? formatMinorCurrency(payment.amountMinor, payment.currency) : t('refund.unavailable')}</dd></div>
            <div><dt>{t('refund.reason')}</dt><dd>{reason ? t(`refund.reasons.${reason}`) : t('refund.unavailable')}</dd></div></dl>
        </section>
        {status ? <section className="booking-card" aria-live="polite">
          <h2>{refunded ? t('refund.recorded') : t('refund.notRecorded')}</h2>
          <p>{result ? t(`refund.states.${result.refund.status}`) : t('refund.statusLimited')}</p>
          <dl className="refund-facts"><div><dt>{t('refund.applicationTime')}</dt><dd>{t('refund.unavailable')}</dd></div></dl>
          <h3>{t('refund.history')}</h3>
          {result ? <dl className="refund-facts"><div><dt>{t('refund.reference')}</dt><dd>{result.refund.id}</dd></div><div><dt>{t('refund.amount')}</dt><dd>{formatMinorCurrency(result.refund.amountMinor, result.refund.currency)}</dd></div></dl> : <p>{t('refund.historyLimited')}</p>}
          <button className="secondary-action" disabled={busy} onClick={() => { setResult(undefined); setRevision(n => n + 1); }}>{t('refund.refresh')}</button>
        </section> : failure ? <section className="booking-card">
          <p>{booking.status === 'cancelled' ? t('refund.cancelledNotice') : t('refund.failedNotice')}</p>
          {error != null && canRetryRefund(error) && eligible && reason && <button className="primary-action" disabled={busy || retryWaiting} onClick={() => void submit()}>{busy ? t('refund.submitting') : retryWaiting ? t('refund.retryWaiting') : t('refund.retry')}</button>}
          {!error && <Link className="secondary-action" to={base}>{t('refund.edit')}</Link>}
        </section> : !eligible ? <p className="booking-placeholder" role="status">{t('refund.ineligible')}</p> : confirmation ? <section className="booking-card">
          <p>{booking.status === 'cancelled' ? t('refund.fullOnly') : t('refund.cancelWarning')}</p>
          <div className="refund-actions"><button className="secondary-action" disabled={busy} onClick={() => navigate(base)}>{t('refund.edit')}</button><button className="primary-action" disabled={busy} onClick={() => void submit()}>{busy ? t('refund.submitting') : t('refund.confirm')}</button></div>
        </section> : <form className="booking-card booking-form" onSubmit={e => { e.preventDefault(); if (reason) navigate(`${base}/confirmation`); }}>
          <p>{t('refund.fullOnly')}</p>
          <label htmlFor="refund-reason">{t('refund.reason')}</label>
          <select id="refund-reason" required value={reason} onChange={e => setReason(e.target.value as RefundReason | '')}>
            <option value="">{t('refund.choose')}</option>{refundReasons.map(r => <option key={r} value={r}>{t(`refund.reasons.${r}`)}</option>)}
          </select>
          <button className="primary-action" type="submit">{t('refund.review')}</button>
        </form>}
      </>}
      {!loading && error != null && !failure && <button className="secondary-action" onClick={() => setRevision(n => n + 1)}>{t('refund.refresh')}</button>}
      <div className="refund-actions">{busy ? <span role="status">{t('refund.submitting')}</span> : <Link className="secondary-action" to={details}>{t('refund.back')}</Link>}</div>
    </div>
  </BookingShell>;
}
