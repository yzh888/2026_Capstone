import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { bookingsApi } from '../../api/bookings';
import { supportApi } from '../../api/support';
import type { Booking, Conversation } from '../../types/api';
import { bookingConversations, bookingError, bookingLabels, bookingTime, inputTimezone, ownsBooking, type BookingRole } from '../../utils/booking';
import { formatMinorCurrency } from '../../utils/currency';

// Each load uses the full authorized collection (briefly cached); errors never masquerade
// as empty data. A failed page rejects the entire refresh.
export function useBookings(role: BookingRole) {
  const { user } = useAuth();
  const [state, setState] = useState<{ userId?: string; role?: BookingRole; items?: Booking[]; error?: string; loading: boolean }>({ loading: true });
  const [revision, setRevision] = useState(0);
  const forceNext = useRef(false);
  const refresh = useCallback(() => { forceNext.current = true; setRevision(n => n + 1); }, []);
  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    const force = forceNext.current; forceNext.current = false;
    setState(old => old.userId === user.id && old.role === role ? { ...old, loading: true, error: undefined } : { userId: user.id, role, loading: true });
    void (async () => {
      try {
        const [all, provider] = await Promise.all([bookingsApi.all(controller.signal, force), role === 'provider' ? bookingsApi.ownProvider(controller.signal) : Promise.resolve(null)]);
        if (!controller.signal.aborted) setState({ userId: user.id, role, items: all.filter(b => ownsBooking(b, role, user.id, provider?.provider.id)), loading: false });
      } catch (error) {
        if (!controller.signal.aborted) setState(old => ({ ...old, userId: user.id, role, error: bookingError(error), loading: false }));
      }
    })();
    return () => controller.abort();
  }, [user?.id, role, revision]);
  useEffect(() => {
    const visible = () => { if (!document.hidden) setRevision(n => n + 1); };
    document.addEventListener('visibilitychange', visible);
    return () => document.removeEventListener('visibilitychange', visible);
  }, [refresh]);
  const current = state.userId === user?.id && state.role === role;
  return { items: current ? state.items : undefined, error: current ? state.error : undefined, loading: !current || state.loading, refresh };
}
export function BookingShell({ title, role, children }: { title: string; role: BookingRole; children: ReactNode }) {
  return <main className="booking-page"><div className="booking-shell"><Link className="back-link" to={`/${role}/bookings`}>← All bookings</Link><p className="business-kicker">{role} workspace</p><h1>{title}</h1>{children}</div></main>;
}
export function BookingFailure({ message, retry }: { message?: string; retry: () => void }) {
  return message ? <div className="error" role="alert"><p>{message}</p><button type="button" className="secondary-action" onClick={retry}>Try again</button></div> : null;
}
export function BookingFacts({ booking: b }: { booking: Booking }) {
  return <dl className="booking-facts"><div><dt>Status</dt><dd><span className={`status-chip ${b.status}`}>{bookingLabels[b.status]}</span></dd></div><div><dt>Agreed amount</dt><dd>{formatMinorCurrency(b.agreedPriceMinor, b.currency)} ({b.currency})</dd></div><div><dt>Start · {inputTimezone}</dt><dd>{bookingTime(b.startsAt)}</dd></div><div><dt>End · {inputTimezone}</dt><dd>{bookingTime(b.endsAt)}</dd></div><div><dt>Request reference</dt><dd>{b.serviceRequestId}</dd></div><div><dt>Booking reference</dt><dd>{b.id}</dd></div></dl>;
}
export function BookingCard({ booking: b, role }: { booking: Booking; role: BookingRole }) {
  return <article className="booking-card"><div className="booking-card-heading"><h2><Link to={`/${role}/bookings/${b.id}`}>Service booking · {b.id.slice(0, 8)}</Link></h2><span className={`status-chip ${b.status}`}>{bookingLabels[b.status]}</span></div><p>{role === 'customer' ? 'Provider' : 'Customer'} reference: {role === 'customer' ? b.providerId : b.customerId}</p><p>Request reference: {b.serviceRequestId}</p><p>{bookingTime(b.startsAt)} – {bookingTime(b.endsAt)} · {inputTimezone}</p><strong>{formatMinorCurrency(b.agreedPriceMinor, b.currency)} ({b.currency})</strong><Link className="booking-card-link" to={`/${role}/bookings/${b.id}`}>View booking</Link></article>;
}
export function UpcomingBookings({ role }: { role: BookingRole }) {
  const { items, loading, error, refresh } = useBookings(role);
  const upcoming = items?.filter(b => ['pending', 'confirmed', 'in_progress'].includes(b.status) && new Date(b.endsAt).getTime() > Date.now()).sort((a, b) => a.startsAt.localeCompare(b.startsAt)).slice(0, 3);
  return <div className="booking-upcoming"><Link to={`/${role}/bookings`}>View all bookings</Link><BookingFailure message={error} retry={refresh} />{!items && loading && <p role="status">Loading bookings…</p>}{upcoming?.length === 0 && <p>No upcoming bookings.</p>}{upcoming?.map(b => <BookingCard key={b.id} booking={b} role={role} />)}</div>;
}
export function BookingContact({ booking, role }: { booking: Booking; role: BookingRole }) {
  const [items, setItems] = useState<Conversation[]>();
  const [opened, setOpened] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!opened) return;
    const controller = new AbortController(); setItems(undefined); setError('');
    supportApi.listAll(controller.signal, revision > 0).then(all => { if (!controller.signal.aborted) setItems(bookingConversations(all, booking)); }).catch(e => { if (!controller.signal.aborted) setError(bookingError(e)); });
    return () => controller.abort();
  }, [booking.id, booking.customerId, booking.providerId, booking.serviceRequestId, revision, opened]);
  return <section className="booking-card"><h2>Contact {role === 'customer' ? 'provider' : 'customer'}</h2>{!opened && <button type="button" className="secondary-action" onClick={() => setOpened(true)}>Find linked conversation</button>}<BookingFailure message={error} retry={() => setRevision(n => n + 1)} />{opened && !items && !error && <p role="status">Checking linked conversations…</p>}{items?.map(c => <p key={c.id}><Link to={`/${role}/messages/${c.id}`}>Open conversation · {c.id.slice(0, 8)}</Link></p>)}{items?.length === 0 && <p>No conversation is linked to this request or booking. Starting a linked conversation is not available yet.</p>}<p className="booking-muted">Messages do not confirm, cancel or change the booking.</p></section>;
}
