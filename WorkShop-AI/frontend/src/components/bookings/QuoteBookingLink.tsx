import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../auth/AuthContext';
import { bookingsApi } from '../../api/bookings';
import type { Booking, ServiceRequest } from '../../types/api';
import { activeBooking, bookingError } from '../../utils/booking';
import { userMessageText, type UserMessage } from '../../utils/errors';
export function QuoteBookingLink({ quoteId, request }: { quoteId: string; request: ServiceRequest }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const route = useLocation();
  const [items, setItems] = useState<Booking[]>();
  const [error, setError] = useState<UserMessage | null>(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController(); setItems(undefined); setError(null);
    bookingsApi.all(controller.signal, revision > 0).then(all => { if (!controller.signal.aborted) setItems(all); }).catch(e => { if (!controller.signal.aborted) setError(bookingError(e)); });
    return () => controller.abort();
  }, [quoteId, request.id, request.status, user?.id, revision]);
  if (error) return <div role="alert"><p>{userMessageText(error)}</p><button onClick={() => setRevision(n => n + 1)}>{t('bookings.quoteLink.retry')}</button></div>;
  if (!items) return <p role="status">{t('bookings.quoteLink.checking')}</p>;
  const existing = activeBooking(items, user?.id || '', request.id, quoteId);
  if (existing) return <Link className="primary-action" to={`/customer/bookings/${existing.id}`}>{t('bookings.quoteLink.viewBooking')}</Link>;
  if (['closed', 'cancelled'].includes(request.status)) return <p>{t('bookings.quoteLink.requestClosed', { status: t(`bookings.requestStatus.${request.status}`) })}</p>;
  return <Link className="primary-action" state={route.state} to={`/customer/bookings/new?quoteId=${encodeURIComponent(quoteId)}`}>{t('bookings.quoteLink.continue')}</Link>;
}
