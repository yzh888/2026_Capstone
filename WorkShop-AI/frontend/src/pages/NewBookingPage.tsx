import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { bookingsApi } from '../api/bookings';
import { BookingFailure } from '../components/bookings/BookingShared';
import type { Booking, Location, ProviderProfile, Quote, ServiceRequest } from '../types/api';
import { activeBooking, bookingError, bookingTimes, localInput, uncertain } from '../utils/booking';
import { formatMinorCurrency } from '../utils/currency';
import { BookingConfirmationModal, type BookingDraft } from '../components/bookings/BookingConfirmationModal';

export function NewBookingPage() {
  const { user } = useAuth(); const [params] = useSearchParams();
  return <NewBooking key={`${user?.id}:${params.get('quoteId')}`} userId={user?.id || ''} quoteId={params.get('quoteId') || ''} />;
}
function NewBooking({ userId, quoteId }: { userId: string; quoteId: string }) {
  const navigate = useNavigate();
  const route = useLocation();
  const draft = (route.state as { bookingDraft?: BookingDraft } | null)?.bookingDraft;
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [data, setData] = useState<{ quote: Quote; request: ServiceRequest; provider: ProviderProfile; locations: Location[] }>();
  const [existing, setExisting] = useState<Booking>();
  const [start, setStart] = useState(''), [end, setEnd] = useState(''), [locationId, setLocationId] = useState('');
  const [error, setError] = useState(''), [formError, setFormError] = useState('');
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [revision, setRevision] = useState(0);
  const marker = `workshop-ai.booking-attempt:${userId}:${quoteId}`;
  const [unresolved, setUnresolved] = useState(() => { try { return !!sessionStorage.getItem(marker); } catch { return false; } });
  const alive = useRef(true), locked = useRef(false), initialized = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  function attemptPending(value: boolean) {
    setUnresolved(value);
    try { if (value) sessionStorage.setItem(marker, 'pending'); else sessionStorage.removeItem(marker); } catch { /* In-memory guard still applies. */ }
  }
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError('');
    void (async () => {
      try {
        if (!quoteId) throw new Error('Choose an accepted quote from My Requests.');
        const { quote } = await bookingsApi.quote(quoteId, controller.signal);
        const [requestResult, providerResult, locations, all] = await Promise.all([
          bookingsApi.request(quote.serviceRequestId, controller.signal), bookingsApi.provider(quote.providerId, controller.signal), bookingsApi.locations(controller.signal), bookingsApi.all(controller.signal),
        ]);
        if (controller.signal.aborted) return;
        const request = requestResult.serviceRequest;
        if (request.customerId !== userId) throw new Error('This quote does not belong to your customer account.');
        setExisting(activeBooking(all, userId, request.id, quote.id));
        setData({ quote, request, provider: providerResult.provider, locations });
        if (!initialized.current) {
          const proposed = quote.proposedStartAt && quote.proposedEndAt;
          const saved = draft?.userId === userId && draft.quoteId === quoteId ? draft : undefined;
          setStart(saved?.start ?? localInput(proposed ? quote.proposedStartAt : request.preferredStartAt));
          setEnd(saved?.end ?? localInput(proposed ? quote.proposedEndAt : request.preferredEndAt));
          setLocationId(saved?.locationId ?? request.locationId); initialized.current = true;
        }
      } catch (e) { if (!controller.signal.aborted) setError(e instanceof Error && !(e instanceof TypeError) && e.name !== 'ApiError' ? e.message : bookingError(e)); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [quoteId, userId, revision]);
  async function reconcile() {
    if (locked.current || !data) return;
    locked.current = true; setBusy(true); setFormError('');
    try {
      const all = await bookingsApi.all(undefined, true);
      if (!alive.current) return;
      const match = activeBooking(all, userId, data.request.id, quoteId);
      if (match) { attemptPending(false); navigate(`/customer/bookings/${match.id}`, { replace: true }); }
      else { attemptPending(false); setFormError('No existing booking was found. Review the details before submitting again.'); }
    } catch (e) { if (alive.current) setFormError(bookingError(e)); }
    finally { locked.current = false; if (alive.current) setBusy(false); }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!data || locked.current || unresolved || existing) return;
    let times: { startsAt: string; endsAt: string };
    try {
      setFieldErrors({});
      times = bookingTimes(start, end);
      if (!data.locations.some(l => l.id === locationId)) throw new Error('Choose a valid service location.');
    } catch (e) {
      const message = (e as Error).message;
      const validStart = !!start && Number.isFinite(new Date(start).getTime()) && localInput(new Date(start).toISOString()) === start;
      const field = message.startsWith('Choose') ? 'location' : message.startsWith('End') || (message.startsWith('Enter') && validStart) ? 'end' : 'start';
      setFieldErrors({ [field]: message }); setFormError(''); return;
    }
    locked.current = true; setBusy(true); setFormError('');
    let sent = false;
    try {
      // Recheck current quote/request and every booking page immediately before
      // submission. The server's unique indexes remain the concurrency guard.
      const [q, r, all] = await Promise.all([bookingsApi.quote(quoteId, undefined, true), bookingsApi.request(data.request.id, undefined, true), bookingsApi.all(undefined, true)]);
      if (!alive.current) return;
      const match = activeBooking(all, userId, r.serviceRequest.id, quoteId);
      if (match) { setExisting(match); return; }
      if (r.serviceRequest.customerId !== userId || q.quote.status !== 'accepted' || ['closed', 'cancelled'].includes(r.serviceRequest.status)) {
        setData({ ...data, quote: q.quote, request: r.serviceRequest });
        setFormError('This request is no longer eligible for booking.'); return;
      }
      times = bookingTimes(start, end);
      attemptPending(true); sent = true;
      const result = await bookingsApi.create({ quoteId, locationId, ...times });
      if (!alive.current) return;
      attemptPending(false); navigate(`/customer/bookings/${result.booking.id}`, { replace: true });
    } catch (e) {
      if (!alive.current) return;
      if (sent && uncertain(e)) {
        setFormError('The submission result is uncertain. Check booking status before trying again.');
        try {
          const all = await bookingsApi.all(undefined, true);
          if (!alive.current) return;
          const match = activeBooking(all, userId, data.request.id, quoteId);
          if (match) { attemptPending(false); navigate(`/customer/bookings/${match.id}`, { replace: true }); }
        } catch { /* Leave the pending marker and require an explicit check. */ }
      } else {
        if (sent) attemptPending(false);
        setFormError(e instanceof Error && e.name === 'Error' ? e.message : bookingError(e));
        if (e && typeof e === 'object' && 'code' in e && e.code === 'INVALID_LOCATION') setFieldErrors({ location: bookingError(e) });
        setRevision(n => n + 1);
      }
    } finally { locked.current = false; if (alive.current) setBusy(false); }
  }
  const eligible = data?.quote.status === 'accepted' && data.request.customerId === userId && !['closed', 'cancelled'].includes(data.request.status);
  function close() {
    if (locked.current) return;
    navigate(data ? `/customer/requests/${data.request.id}` : '/customer/requests', {
      replace: true,
      state: initialized.current ? { bookingDraft: { userId, quoteId, start, end, locationId } } : undefined,
    });
  }
  return <BookingConfirmationModal busy={busy} onClose={close} canSubmit={!!data && !!eligible && !existing && !loading && !error} unresolved={unresolved} onSubmit={submit}
    start={start} end={end} locationId={locationId} setStart={setStart} setEnd={setEnd} setLocationId={setLocationId} locations={data?.locations || []} fieldErrors={fieldErrors}>
    <BookingFailure message={error} retry={() => setRevision(n => n + 1)} />
    {loading && <p role="status">Checking booking information…</p>}
    {!loading && !error && data && <>
      <section className="booking-quote-summary" aria-label="Accepted quote"><div><h3>{data.request.rawQuery || 'Service request'}</h3><p>{data.provider.businessName}</p></div><strong>{formatMinorCurrency(data.quote.amountMinor, data.quote.currency)} {data.quote.currency}</strong>{(data.quote.message || data.request.description) && <p className="booking-quote-note">{data.quote.message || data.request.description}</p>}</section>
      {existing ? <section><h3>A booking already exists</h3><p>This request or quote already has a non-cancelled booking, including completed bookings.</p><Link className="primary-action" to={`/customer/bookings/${existing.id}`}>View booking</Link></section> : !eligible ? <p role="alert">Only an accepted quote on an eligible request can be booked. This request is {data.request.status} and the quote is {data.quote.status}.</p> : null}
    </>}
    {formError && <p className="error" role="alert">{formError}</p>}
    {unresolved && <div role="status"><p>A previous submission needs checking before you submit again.</p><button type="button" disabled={busy} onClick={() => void reconcile()}>Check booking status</button></div>}
  </BookingConfirmationModal>;
}
