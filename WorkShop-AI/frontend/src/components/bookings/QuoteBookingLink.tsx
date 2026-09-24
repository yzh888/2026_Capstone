import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { bookingsApi } from '../../api/bookings';
import type { Booking, ServiceRequest } from '../../types/api';
import { activeBooking, bookingError } from '../../utils/booking';
export function QuoteBookingLink({ quoteId, request }: { quoteId: string; request: ServiceRequest }) {
  const { user } = useAuth();
  const route = useLocation();
  const [items, setItems] = useState<Booking[]>();
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController(); setItems(undefined); setError('');
    bookingsApi.all(controller.signal, revision > 0).then(all => { if (!controller.signal.aborted) setItems(all); }).catch(e => { if (!controller.signal.aborted) setError(bookingError(e)); });
    return () => controller.abort();
  }, [quoteId, request.id, request.status, user?.id, revision]);
  if (error) return <div role="alert"><p>{error}</p><button onClick={() => setRevision(n => n + 1)}>Retry booking lookup</button></div>;
  if (!items) return <p role="status">Checking bookings…</p>;
  const existing = activeBooking(items, user?.id || '', request.id, quoteId);
  if (existing) return <Link className="primary-action" to={`/customer/bookings/${existing.id}`}>View booking</Link>;
  if (['closed', 'cancelled'].includes(request.status)) return <p>This request is {request.status}. A new booking cannot be created.</p>;
  return <Link className="primary-action" state={route.state} to={`/customer/bookings/new?quoteId=${encodeURIComponent(quoteId)}`}>Continue booking</Link>;
}
