import { useEffect, useState } from 'react';
import { BookingCard, BookingFailure, BookingShell, useBookingMetadata, useBookings } from '../components/bookings/BookingShared';
import { bookingLabels, bookingStatuses, type BookingRole } from '../utils/booking';
import type { BookingStatus } from '../types/api';
import { CustomerActivityHeader } from '../components/CustomerActivityHeader';
import { useAuth } from '../auth/AuthContext';
import { supportApi } from '../api/support';
export function BookingsPage({ role }: { role: BookingRole }) {
  const { user } = useAuth();
  const { items, loading, error, refresh } = useBookings(role);
  const [status, setStatus] = useState<BookingStatus | ''>('');
  const [page, setPage] = useState(1);
  const [unreadBookingIds, setUnreadBookingIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    setUnreadBookingIds(new Set());
    if (role !== 'provider' || !user) return;
    const controller = new AbortController();
    void supportApi.providerActivityNotifications(user.id, { unreadOnly: true, signal: controller.signal, force: true })
      .then(({ bookings }) => {
        if (!controller.signal.aborted) setUnreadBookingIds(new Set(bookings.flatMap((notification) =>
          typeof notification.metadata?.bookingId === 'string' ? [notification.metadata.bookingId] : [])));
      })
      .catch(() => { /* Notification hints must not affect the booking list. */ });
    return () => controller.abort();
  }, [role, user?.id]);
  const filtered = items?.filter(b => !status || b.status === status).sort((a, b) => {
    if (role === 'provider' && !status && (a.status === 'pending') !== (b.status === 'pending')) return a.status === 'pending' ? -1 : 1;
    return b.startsAt.localeCompare(a.startsAt) || b.id.localeCompare(a.id);
  });
  const pages = Math.max(1, Math.ceil((filtered?.length || 0) / 10));
  const current = Math.min(page, pages);
  const visible = filtered?.slice((current - 1) * 10, current * 10);
  const metadata = useBookingMetadata(visible, role);
  const content = <>
    <div className="booking-toolbar"><label>Status<select value={status} onChange={e => { setStatus(e.target.value as BookingStatus | ''); setPage(1); }}><option value="">All statuses</option>{bookingStatuses.map(s => <option value={s} key={s}>{bookingLabels[s]}</option>)}</select></label>
    {/* <button className="secondary-action" disabled={loading} onClick={refresh}>{loading && items ? 'Refreshing…' : 'Refresh bookings'}</button> */}
    </div>
    <BookingFailure message={error} retry={refresh} />
    {!items && loading && <p role="status">Loading bookings…</p>}
    {items && !error && filtered?.length === 0 && <section className="booking-card"><h2>{items.length ? 'No bookings match this status' : 'No bookings yet'}</h2><p>{items.length ? 'Choose another status to see your bookings.' : 'Bookings will appear here after an accepted quote is booked.'}</p></section>}
    {visible?.map(b => <BookingCard key={b.id} booking={b} role={role} metadata={metadata} unread={unreadBookingIds.has(b.id)} />)}
    {filtered && filtered.length > 0 && <nav className="booking-toolbar" aria-label="Booking pages"><button disabled={current <= 1} onClick={() => setPage(current - 1)}>Previous</button><span>Page {current} of {pages} · {filtered.length} bookings</span><button disabled={current >= pages} onClick={() => setPage(current + 1)}>Next</button></nav>}
  </>;
  if (role === 'customer') {
    return <main className="booking-page"><div className="booking-shell"><CustomerActivityHeader />{content}</div></main>;
  }
  return <BookingShell title="Bookings" role={role}>{content}</BookingShell>;
}
