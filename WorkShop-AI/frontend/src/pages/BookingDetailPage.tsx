import { BookingReviewForm } from '../components/ratings/Ratings';
import { Modal } from '../components/Modal';
import { useEffect, useRef, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthContext';
import { bookingsApi } from '../api/bookings';
import { paymentsApi } from '../api/payments';
import { supportApi } from '../api/support';
import { BookingContact, BookingFacts, BookingFailure, BookingShell } from '../components/bookings/BookingShared';
import type { LayoutOutletContext } from '../components/Layout';
import { QuoteBookingLink } from '../components/bookings/QuoteBookingLink';
import type { Booking, Payment, PaymentStatus, Quote, ServiceRequest } from '../types/api';
import { bookingActions, bookingError, ownsBooking, type BookingRole } from '../utils/booking';
import { formatMinorCurrency } from '../utils/currency';
import { formatLocationLabel } from '../utils/location';
import { userMessageText, type UserMessage } from '../utils/errors';
import { formatLocale } from '../i18n';
import { celebrate } from '../utils/celebrate';

const paymentChipClasses: Record<PaymentStatus, string> = {
  pending: 'pending',
  authorized: 'confirmed',
  succeeded: 'completed',
  failed: 'rejected',
  cancelled: 'cancelled',
  refunded: 'inactive',
};
function relevantPayment(payments: Payment[], bookingId: string) {
  const matching = payments
    .filter((item) => item.bookingId === bookingId && item.processor === 'stripe')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return matching.find((item) => ['succeeded', 'authorized', 'pending', 'refunded'].includes(item.status)) || matching[0] || null;
}

function formatPaymentDate(value: string) {
  return new Intl.DateTimeFormat(formatLocale(), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(new Date(value));
}

export function BookingDetailPage({ role, payment = false }: { role: BookingRole; payment?: boolean }) {
  const { id = '' } = useParams(); const { user } = useAuth();
  return <BookingDetail key={`${user?.id}:${role}:${id}:${payment}`} id={id} userId={user?.id || ''} role={role} payment={payment} />;
}
function BookingDetail({ id, userId, role, payment }: { id: string; userId: string; role: BookingRole; payment: boolean }) {
  const { t } = useTranslation();
  const outletContext = useOutletContext<LayoutOutletContext | undefined>();
  const setHasUnreadProviderRequests = outletContext?.setHasUnreadProviderRequests;
  const setHasUnreadProviderBookings = outletContext?.setHasUnreadProviderBookings;
  const [booking, setBooking] = useState<Booking>();
  const [currentPayment, setCurrentPayment] = useState<Payment | null>();
  const [paymentRecords, setPaymentRecords] = useState<Payment[]>([]);
  const [paymentLoading, setPaymentLoading] = useState(false), [paymentUnavailable, setPaymentUnavailable] = useState(false);
  const [quote, setQuote] = useState<Quote>();
  const [request, setRequest] = useState<ServiceRequest>();
  const [verificationStatus, setVerificationStatus] = useState<string>();
  const [providerName, setProviderName] = useState(''), [location, setLocation] = useState('');
  const [error, setError] = useState<UserMessage | null>(null), [extraError, setExtraError] = useState<UserMessage | null>(null), [actionError, setActionError] = useState<UserMessage | null>(null);
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [revision, setRevision] = useState(0);
  const [decision, setDecision] = useState<'confirmed' | 'cancelled' | 'in_progress' | 'completed'>();
  const alive = useRef(true), locked = useRef(false);
  const extrasLoaded = useRef(false);
  const savedBooking = useRef<Booking | undefined>(undefined);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    if (role !== 'provider' || !userId || !id) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const activity = await supportApi.providerActivityNotifications(userId, { unreadOnly: true, signal: controller.signal, force: true });
        const matching = activity.bookings.filter((notification) => notification.metadata?.bookingId === id);
        if (matching.length) await Promise.allSettled(matching.map((notification) => supportApi.markNotificationRead(notification.id)));
        if (controller.signal.aborted) return;
        const latest = matching.length
          ? await supportApi.providerActivityNotifications(userId, { unreadOnly: true, signal: controller.signal, force: true })
          : activity;
        if (controller.signal.aborted) return;
        setHasUnreadProviderRequests?.(latest.requests.length > 0);
        setHasUnreadProviderBookings?.(latest.bookings.length > 0);
      } catch { /* Notification failures must not affect booking details. */ }
    })();
    return () => controller.abort();
  }, [id, role, userId, setHasUnreadProviderRequests, setHasUnreadProviderBookings]);
  useEffect(() => {
    if (busy) return;
    const controller = new AbortController(); setLoading(true); setError(null);
    void (async () => {
      try {
        const saved = savedBooking.current; savedBooking.current = undefined;
        const [result, provider] = await Promise.all([saved ? Promise.resolve({ booking: saved }) : bookingsApi.get(id, controller.signal, revision > 0), role === 'provider' ? bookingsApi.ownProvider(controller.signal) : Promise.resolve(null)]);
        if (controller.signal.aborted) return;
        if (!ownsBooking(result.booking, role, userId, provider?.provider.id)) {
          setBooking(undefined); setError({ key: 'bookings.detail.notAvailable' }); setLoading(false); return;
        }
        setBooking(result.booking); setLoading(false);
        // Ancillary failures must not hide the authorized booking. In particular,
        // providers may no longer read a request after it becomes booked.
        const b = result.booking;
        if (extrasLoaded.current) {
          if (role === 'customer' && b.status === 'cancelled') {
            try {
              const r = await bookingsApi.request(b.serviceRequestId, controller.signal);
              if (!controller.signal.aborted) { setRequest(r.serviceRequest.customerId === userId ? r.serviceRequest : undefined); setExtraError(null); }
            } catch { if (!controller.signal.aborted) { setRequest(undefined); setExtraError({ key: 'bookings.detail.rebookingCheckFailed' }); } }
          }
          return;
        }
        const extras = await Promise.allSettled([
          bookingsApi.quote(b.quoteId, controller.signal),
          bookingsApi.provider(b.providerId, controller.signal),
          bookingsApi.locations(controller.signal),
          role === 'customer' ? bookingsApi.request(b.serviceRequestId, controller.signal) : Promise.resolve(null),
        ]);
        if (controller.signal.aborted) return;
        const [q, p, l, r] = extras;
        setQuote(q.status === 'fulfilled' ? q.value.quote : undefined);
        setProviderName(p.status === 'fulfilled' ? p.value.provider.businessName : '');
        setVerificationStatus(p.status === 'fulfilled' ? p.value.provider.verificationStatus : undefined);
        const matchedLocation = l.status === 'fulfilled' ? l.value.find(item => item.id === b.locationId) : undefined;
        setLocation(matchedLocation ? formatLocationLabel(matchedLocation) : '');
        setRequest(r.status === 'fulfilled' && r.value?.serviceRequest.customerId === userId ? r.value.serviceRequest : undefined);
        extrasLoaded.current = !extras.some(item => item.status === 'rejected');
        setExtraError(extras.some(item => item.status === 'rejected') ? { key: 'bookings.detail.extrasFailed' } : null);
      } catch (e) {
        if (!controller.signal.aborted) { setError(bookingError(e)); setLoading(false); }
      }
    })();
    return () => controller.abort();
  }, [id, userId, role, revision, busy]);
  useEffect(() => {
    if (!booking || (role === 'customer' && booking.customerId !== userId)) return;
    const controller = new AbortController();
    setCurrentPayment(undefined); setPaymentRecords([]); setPaymentLoading(true); setPaymentUnavailable(false);
    void paymentsApi.all(controller.signal)
      .then((payments) => {
        if (controller.signal.aborted) return;
        setPaymentRecords(payments
          .filter((item) => item.bookingId === booking.id && item.processor === 'stripe')
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
        setCurrentPayment(relevantPayment(payments, booking.id));
      })
      .catch(() => { if (!controller.signal.aborted) { setCurrentPayment(undefined); setPaymentRecords([]); setPaymentUnavailable(true); } })
      .finally(() => { if (!controller.signal.aborted) setPaymentLoading(false); });
    return () => controller.abort();
  }, [booking?.id, booking?.customerId, id, role, userId, revision]);
  useEffect(() => {
    let lastVisibleCheck = Date.now();
    const refresh = () => { if (!document.hidden && !locked.current && Date.now() - lastVisibleCheck >= 30_000) { lastVisibleCheck = Date.now(); setRevision(n => n + 1); } };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, []);
  async function act() {
    if (!decision || !booking || locked.current || loading || error || !bookingActions(booking.status, role).includes(decision)) return;
    locked.current = true; setBusy(true); setActionError(null);
    try {
      const result = await bookingsApi.update(id, decision);
      if (alive.current) {
        savedBooking.current = result.booking; setBooking(result.booking); setDecision(undefined);
        if (result.booking.status === 'confirmed' || result.booking.status === 'completed') celebrate();
      }
    } catch (e) { if (alive.current) { setActionError(bookingError(e)); setDecision(undefined); } }
    finally { locked.current = false; if (alive.current) { setBusy(false); setRevision(n => n + 1); } }
  }
  return (
    <BookingShell
      title={payment ? t('bookings.detail.paymentTitle') : t('bookings.detail.title')}
      role={role}
    >
      <BookingFailure
        message={error}
        retry={() => setRevision((n) => n + 1)}
      />

      {loading && !booking && <p role="status">{t('bookings.detail.loading')}</p>}

      {booking && (
        <>
          <section className="booking-card">
            <h2>{request?.rawQuery || t('bookings.card.serviceBooking')}</h2>

            <p>
              {role === 'customer'
                ? providerName || t('bookings.card.serviceProvider')
                : t('bookings.card.customer')}
            </p>

            <BookingFacts booking={booking} />

            {role === 'customer' && !paymentLoading && !paymentUnavailable && currentPayment &&
              (currentPayment.status === 'refunded' || (currentPayment.status === 'succeeded' && ['confirmed', 'cancelled'].includes(booking.status))) && (
                <p><Link className="secondary-action" to={`/customer/bookings/${id}/refund${currentPayment.status === 'refunded' ? '/status' : ''}`}>
                  {currentPayment.status === 'refunded' ? t('refund.statusTitle') : t('refund.requestTitle')}
                </Link></p>
              )}

            {role === 'customer' && (
              <>
                <hr className="booking-divider" />

                <div className="booking-payment">
                  <div className="booking-payment-row">
                    <strong>{t('bookings.payment.status')}</strong>
                    {paymentLoading ||
                      (currentPayment === undefined && !paymentUnavailable) ? (
                      <span role="status">{t('bookings.payment.checking')}</span>
                    ) : paymentUnavailable ? (
                      <span role="status">{t('bookings.payment.unavailable')}</span>
                    ) : currentPayment ? (
                      <span
                        className={`status-chip ${paymentChipClasses[currentPayment.status]}`}
                      >
                        {t(`bookings.paymentStatus.${currentPayment.status}`)}
                      </span>
                    ) : (
                      <span>{t('bookings.payment.unpaid')}</span>
                    )}
                  </div>

                  {currentPayment && (
                    <div className="booking-payment-row">
                      <span className="booking-payment-label">{t('bookings.payment.amount')}</span>
                      <strong>
                        {formatMinorCurrency(
                          currentPayment.amountMinor,
                          currentPayment.currency,
                        )}{' '}
                        ({currentPayment.currency})
                      </strong>
                    </div>
                  )}

                  {!paymentLoading && !paymentUnavailable && (
                    <div className="booking-payment-records">
                      <div className="booking-payment-records-heading">
                        <strong>{t('bookings.payment.records')}</strong>
                        <span>
                          {t('bookings.payment.transactions', { count: paymentRecords.length })}
                        </span>
                      </div>

                      {paymentRecords.map((record) => (
                        <div className="booking-payment-record" key={record.id}>
                          <div>
                            <div>{t('bookings.payment.record', { date: formatPaymentDate(record.createdAt) })}</div>
                            <div className="booking-payment-label">
                              {formatMinorCurrency(record.amountMinor, record.currency)}{' '}
                              ({record.currency})
                            </div>
                          </div>
                          <span className={`status-chip ${paymentChipClasses[record.status]}`}>
                            {t(`bookings.paymentStatus.${record.status}`)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}

                <p>{t('bookings.detail.location', { location: location || t('bookings.detail.locationUnavailable') })}</p>

                {quote && (
                  <p>
                    {t('bookings.detail.quoteDescription', { message: quote.message || t('bookings.detail.noDescription') })}
                  </p>
                )}

                {role === 'provider' && (
                  <p className="booking-muted">
                    {t('bookings.detail.customerNameUnavailable')}
                  </p>
                )}
              </section>

            {extraError && (
              <div className="booking-placeholder" role="status">
                <p>{userMessageText(extraError)}</p>

                <button
                  onClick={() => {
                    extrasLoaded.current = false;
                    setRevision((n) => n + 1);
                  }}
                >
                  {t('bookings.detail.retryExtras')}
                </button>
              </div>
            )}

            {payment ? (
              <section className="booking-card">
                <h2>{t('bookings.detail.onlinePayments')}</h2>

                <p>
                  {t('bookings.detail.paymentNote')}
                </p>

                {booking.status !== 'confirmed' && (
                  <p>
                    {t('bookings.detail.paymentNotConfirmed')}
                  </p>
                )}

                <Link to={`/customer/bookings/${id}`}>
                  {t('bookings.detail.returnToDetails')}
                </Link>
              </section>
            ) : (
              <>
                {booking.status === 'pending' && (
                  <p className="booking-placeholder" role="status">
                    {t('bookings.detail.awaitingConfirmation')}
                  </p>
                )}

                <section className="booking-card">
                  <h2>{t('bookings.detail.manageTitle')}</h2>

                  {actionError && (
                    <p className="error" role="alert">
                      {userMessageText(actionError)}
                    </p>
                  )}

                  <div className="booking-toolbar">
                    {bookingActions(booking.status, role).map((action) => (
                      <button
                        key={action}
                        className={
                          action === 'cancelled'
                            ? 'secondary-action'
                            : 'primary-action'
                        }
                        disabled={loading || busy || !!error || (
                          action === 'in_progress'
                          && (paymentLoading || paymentUnavailable || currentPayment?.status !== 'succeeded')
                        )}
                        onClick={() => setDecision(action)}
                      >
                        {t(`bookings.actions.${action}`)}
                      </button>
                    ))}

                    <button
                      className="secondary-action"
                      disabled={loading || busy}
                      onClick={() => setRevision((n) => n + 1)}
                    >
                      {t('bookings.detail.refreshStatus')}
                    </button>
                  </div>

                  {role === 'provider' && booking.status === 'confirmed'
                    && currentPayment?.status !== 'succeeded' && (
                    <p className="booking-muted" role="status">
                      {paymentUnavailable
                        ? t('bookings.detail.paymentStatusUnavailable')
                        : paymentLoading || currentPayment === undefined
                          ? t('bookings.detail.checkingPayment')
                          : t('bookings.detail.waitingForPayment')}
                    </p>
                  )}

                  {decision && (
                    <Modal
                      title={t(`bookings.actionQuestion.${decision}`)}
                      busy={busy}
                      onClose={() => {
                        if (!locked.current) {
                          setDecision(undefined);
                        }
                      }}
                      footer={
                        <>
                          <button
                            className="secondary-action"
                            disabled={busy}
                            onClick={() => setDecision(undefined)}
                          >
                            {t('bookings.detail.keepStatus')}
                          </button>

                          <button
                            className="primary-action"
                            disabled={busy || loading || !!error}
                            onClick={() => void act()}
                          >
                            {busy
                              ? t('bookings.detail.saving')
                              : t(`bookings.actionYes.${decision}`)}
                          </button>
                        </>
                      }
                    >
                      <p>
                        {decision === 'cancelled'
                          ? t('bookings.detail.cancelWarning')
                          : t('bookings.detail.statusChangeWarning')}
                      </p>
                    </Modal>
                  )}

                  {role === 'customer' &&
                    booking.status === 'cancelled' && (
                      <div>
                        <h3>{t('bookings.detail.bookAgainTitle')}</h3>

                        <p>
                          {t('bookings.detail.bookAgainText')}
                        </p>

                        {request && quote?.status === 'accepted' ? (
                          <QuoteBookingLink
                            quoteId={booking.quoteId}
                            request={request}
                          />
                        ) : (
                          <p>
                            {t('bookings.detail.rebookingUnknown')}
                          </p>
                        )}
                      </div>
                    )}

                  {role === 'customer' &&
                    booking.status === 'confirmed' &&
                    !paymentLoading &&
                    !paymentUnavailable &&
                    currentPayment === null &&
                    booking.agreedPriceMinor > 0 && (
                      <p>
                        <Link
                          className="primary-action"
                          to={`/customer/bookings/${id}/payment`}
                        >
                          {t('bookings.payment.payNow')}
                        </Link>
                      </p>
                    )}

                  {['pending', 'confirmed'].includes(booking.status) && (
                    <p>
                      <button disabled>
                        {t('bookings.detail.reschedule')}
                      </button>
                    </p>
                  )}

                </section>

                {role === 'customer' && booking.status === 'completed' && (
                  <BookingReviewForm key={booking.id} bookingId={booking.id} providerId={booking.providerId} verificationStatus={verificationStatus} />
                )}
                <BookingContact booking={booking} role={role} />
              </>
            )}
          </>
    )}
        </BookingShell>
      );
}
