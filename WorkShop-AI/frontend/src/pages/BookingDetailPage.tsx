import { Modal } from '../components/Modal';
import { useEffect, useRef, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { bookingsApi } from '../api/bookings';
import { supportApi } from '../api/support';
import { BookingContact, BookingFacts, BookingFailure, BookingShell } from '../components/bookings/BookingShared';
import type { LayoutOutletContext } from '../components/Layout';
import { QuoteBookingLink } from '../components/bookings/QuoteBookingLink';
import type { Booking, Quote, ServiceRequest } from '../types/api';
import { bookingActions, bookingError, ownsBooking, type BookingRole } from '../utils/booking';
import { formatLocationLabel } from '../utils/location';

export function BookingDetailPage({ role, payment = false }: { role: BookingRole; payment?: boolean }) {
  const { id = '' } = useParams(); const { user } = useAuth();
  return <BookingDetail key={`${user?.id}:${role}:${id}:${payment}`} id={id} userId={user?.id || ''} role={role} payment={payment} />;
}
function BookingDetail({ id, userId, role, payment }: { id: string; userId: string; role: BookingRole; payment: boolean }) {
  const outletContext = useOutletContext<LayoutOutletContext | undefined>();
  const setHasUnreadProviderRequests = outletContext?.setHasUnreadProviderRequests;
  const setHasUnreadProviderBookings = outletContext?.setHasUnreadProviderBookings;
  const [booking, setBooking] = useState<Booking>();
  const [quote, setQuote] = useState<Quote>();
  const [request, setRequest] = useState<ServiceRequest>();
  const [providerName, setProviderName] = useState(''), [location, setLocation] = useState('');
  const [error, setError] = useState(''), [extraError, setExtraError] = useState(''), [actionError, setActionError] = useState('');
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
    const controller = new AbortController(); setLoading(true); setError('');
    void (async () => {
      try {
        const saved = savedBooking.current; savedBooking.current = undefined;
        const [result, provider] = await Promise.all([saved ? Promise.resolve({ booking: saved }) : bookingsApi.get(id, controller.signal, revision > 0), role === 'provider' ? bookingsApi.ownProvider(controller.signal) : Promise.resolve(null)]);
        if (controller.signal.aborted) return;
        if (!ownsBooking(result.booking, role, userId, provider?.provider.id)) {
          setBooking(undefined); setError('This booking is not available in your current workspace.'); setLoading(false); return;
        }
        setBooking(result.booking); setLoading(false);
        // Ancillary failures must not hide the authorized booking. In particular,
        // providers may no longer read a request after it becomes booked.
        const b = result.booking;
        if (extrasLoaded.current) {
          if (role === 'customer' && b.status === 'cancelled') {
            try {
              const r = await bookingsApi.request(b.serviceRequestId, controller.signal);
              if (!controller.signal.aborted) { setRequest(r.serviceRequest.customerId === userId ? r.serviceRequest : undefined); setExtraError(''); }
            } catch { if (!controller.signal.aborted) { setRequest(undefined); setExtraError('Rebooking eligibility could not be checked. Retry additional information.'); } }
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
        const matchedLocation = l.status === 'fulfilled' ? l.value.find(item => item.id === b.locationId) : undefined;
        setLocation(matchedLocation ? formatLocationLabel(matchedLocation) : '');
        setRequest(r.status === 'fulfilled' && r.value?.serviceRequest.customerId === userId ? r.value.serviceRequest : undefined);
        extrasLoaded.current = !extras.some(item => item.status === 'rejected');
        setExtraError(extras.some(item => item.status === 'rejected') ? 'Some additional information could not be loaded. Booking information and permitted actions remain available.' : '');
      } catch (e) {
        if (!controller.signal.aborted) { setError(bookingError(e)); setLoading(false); }
      }
    })();
    return () => controller.abort();
  }, [id, userId, role, revision, busy]);
  useEffect(() => {
    let lastVisibleCheck = Date.now();
    const refresh = () => { if (!document.hidden && !locked.current && Date.now() - lastVisibleCheck >= 30_000) { lastVisibleCheck = Date.now(); setRevision(n => n + 1); } };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, []);
  async function act() {
    if (!decision || !booking || locked.current || loading || error || !bookingActions(booking.status, role).includes(decision)) return;
    locked.current = true; setBusy(true); setActionError('');
    try {
      const result = await bookingsApi.update(id, decision);
      if (alive.current) { savedBooking.current = result.booking; setBooking(result.booking); setDecision(undefined); }
    } catch (e) { if (alive.current) { setActionError(`${bookingError(e)} Check the refreshed status before trying again.`); setDecision(undefined); } }
    finally { locked.current = false; if (alive.current) { setBusy(false); setRevision(n => n + 1); } }
  }
  const actionNames = { confirmed: 'Confirm booking', cancelled: 'Cancel booking', in_progress: 'Start service', completed: 'Complete service' };
  return <BookingShell title={payment ? 'Payment' : 'Booking details'} role={role}><BookingFailure message={error} retry={() => setRevision(n => n + 1)} />{loading && !booking && <p role="status">Loading booking…</p>}{booking && <>
    <section className="booking-card"><h2>{request?.rawQuery || 'Service booking'}</h2><p>{role === 'customer' ? providerName || 'Service provider' : 'Customer'}</p><BookingFacts booking={booking} /><p>Location: {location || 'Location unavailable'}</p>{quote && <p>Quote description: {quote.message || 'No additional description.'}</p>}{role === 'provider' && <p className="booking-muted">Customer display name is not available from the current booking and conversation API responses.</p>}{role === 'customer' && request && <Link to={`/customer/requests/${booking.serviceRequestId}`}>View request</Link>}</section>
    {extraError && <div className="booking-placeholder" role="status"><p>{extraError}</p><button onClick={() => { extrasLoaded.current = false; setRevision(n => n + 1); }}>Retry additional information</button></div>}
    {payment ? <section className="booking-card"><h2>Online payments · Coming soon</h2><p>No payment is collected on this page. Refunds are not available yet.</p>{booking.status !== 'confirmed' && <p>The payment entry is available for confirmed bookings. This booking is not currently confirmed.</p>}<Link to={`/customer/bookings/${id}`}>Return to booking details</Link></section> : <>
      {booking.status === 'pending' && <p className="booking-placeholder" role="status">Awaiting provider confirmation. Submitting a booking does not confirm it.</p>}
      <section className="booking-card"><h2>Manage booking</h2>{actionError && <p className="error" role="alert">{actionError}</p>}<div className="booking-toolbar">{bookingActions(booking.status, role).map(action => <button key={action} className={action === 'cancelled' ? 'secondary-action' : 'primary-action'} disabled={loading || busy || !!error} onClick={() => setDecision(action)}>{actionNames[action]}</button>)}<button className="secondary-action" disabled={loading || busy} onClick={() => setRevision(n => n + 1)}>Refresh status</button></div>
      {decision && <Modal title={`${actionNames[decision]}?`} busy={busy} onClose={() => { if (!locked.current) setDecision(undefined); }} footer={<><button className="secondary-action" disabled={busy} onClick={() => setDecision(undefined)}>Keep current status</button><button className="primary-action" disabled={busy || loading || !!error} onClick={() => void act()}>{busy ? 'Saving…' : `Yes, ${actionNames[decision].toLowerCase()}`}</button></>}><p>{decision === 'cancelled' ? 'The cancelled booking will remain in your history. Booking again requires a new availability check and provider confirmation.' : 'This changes the booking status for both participants.'}</p></Modal>}
      {role === 'customer' && booking.status === 'cancelled' && <div><h3>Book again</h3><p>Choose and confirm a new time and location. This creates a new booking; it is not a reschedule.</p>{request && quote?.status === 'accepted' ? <QuoteBookingLink quoteId={booking.quoteId} request={request} /> : <p>Rebooking eligibility cannot be confirmed here. Review the accepted quote and request before continuing.</p>}</div>}
      {role === 'customer' && booking.status === 'confirmed' && <p><Link className="secondary-action" to={`/customer/bookings/${id}/payment`}>Payment · Coming soon</Link></p>}
      {['pending', 'confirmed'].includes(booking.status) && <p><button disabled>Request reschedule · Coming soon</button></p>}
      {role === 'customer' && booking.status === 'completed' && <p><button disabled>Review service · Coming soon</button></p>}
      </section><BookingContact booking={booking} role={role} />
    </>}
  </>}</BookingShell>;
}
