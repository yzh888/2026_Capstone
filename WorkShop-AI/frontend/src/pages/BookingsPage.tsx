import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BookingCard, BookingFailure, BookingShell, useBookingMetadata, useBookings } from '../components/bookings/BookingShared';
import { bookingLabel, bookingStatuses, type BookingRole } from '../utils/booking';
import type { BookingStatus } from '../types/api';
import { CustomerActivityHeader } from '../components/CustomerActivityHeader';
import { useAuth } from '../auth/AuthContext';
import { supportApi } from '../api/support';
export function BookingsPage({ role }: { role: BookingRole }) {
  const { t } = useTranslation();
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
  const changeStatus = (nextStatus: BookingStatus | '') => {
    setStatus(nextStatus);
    setPage(1);
  };

  const statusFilter = (
    <nav className="request-filter-tabs booking-filter-tabs" aria-label={t('bookings.list.statusFilter')}>
      <button type="button" className={status === '' ? 'active' : ''} onClick={() => changeStatus('')}>
        {t('bookings.list.allStatuses')}
      </button>
      {bookingStatuses.map((bookingStatus) => (
        <button
          type="button"
          className={status === bookingStatus ? 'active' : ''}
          key={bookingStatus}
          onClick={() => changeStatus(bookingStatus)}
        >
          {bookingLabel(bookingStatus)}
        </button>
      ))}
    </nav>
  );

  const content = <>
    {statusFilter}
    <BookingFailure message={error} retry={refresh} />
    {!items && loading && <p role="status">{t('bookings.list.loading')}</p>}
    {items && !error && filtered?.length === 0 && <section className="booking-card"><h2>{items.length ? t('bookings.list.noMatchTitle') : t('bookings.list.noBookingsTitle')}</h2><p>{items.length ? t('bookings.list.noMatchText') : t('bookings.list.noBookingsText')}</p></section>}
    {visible?.map(b => <BookingCard key={b.id} booking={b} role={role} metadata={metadata} unread={unreadBookingIds.has(b.id)} />)}
    {filtered && filtered.length > 0 && <nav className="booking-toolbar" aria-label={t('bookings.list.pagesLabel')}><button disabled={current <= 1} onClick={() => setPage(current - 1)}>{t('bookings.list.previous')}</button><span>{t('bookings.list.pageSummary', { current, pages, total: filtered.length })}</span><button disabled={current >= pages} onClick={() => setPage(current + 1)}>{t('bookings.list.next')}</button></nav>}
  </>;
  if (role === 'customer') {
    return <main className="booking-page"><div className="booking-shell"><CustomerActivityHeader />{content}</div></main>;
  }
  return <BookingShell title={t('bookings.list.title')} role={role}>{content}</BookingShell>;
}
