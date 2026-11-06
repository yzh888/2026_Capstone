import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthContext';
import { bookingsApi } from '../api/bookings';
import { BookingFailure } from '../components/bookings/BookingShared';
import { celebrate } from '../utils/celebrate';
import type { Booking, Location, ProviderProfile, Quote, ServiceRequest } from '../types/api';
import { activeBooking, bookingError, BookingTimeError, bookingTimes, localInput, uncertain } from '../utils/booking';
import { formatMinorCurrency } from '../utils/currency';
import { TranslatableError, userMessageText, type UserMessage } from '../utils/errors';
import { BookingConfirmationModal, type BookingDraft } from '../components/bookings/BookingConfirmationModal';

function quoteTimeInput(iso: string | null) {
  if (!iso || !Number.isFinite(Date.parse(iso))) return '';
  const date = new Date(iso);
  return `${localInput(iso)}:${String(date.getSeconds()).padStart(2, '0')}.${String(date.getMilliseconds()).padStart(3, '0')}`;
}

export function NewBookingPage() {
  const { user } = useAuth(); const [params] = useSearchParams();
  return <NewBooking key={`${user?.id}:${params.get('quoteId')}`} userId={user?.id || ''} quoteId={params.get('quoteId') || ''} />;
}
function NewBooking({ userId, quoteId }: { userId: string; quoteId: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const route = useLocation();
  const draft = (route.state as { bookingDraft?: BookingDraft } | null)?.bookingDraft;
  const [fieldErrors, setFieldErrors] = useState<Record<string, UserMessage>>({});
  const [data, setData] = useState<{ quote: Quote; request: ServiceRequest; provider: ProviderProfile; locations: Location[] }>();
  const [existing, setExisting] = useState<Booking>();
  const [start, setStart] = useState(''), [end, setEnd] = useState(''), [locationId, setLocationId] = useState('');
  const [error, setError] = useState<UserMessage | null>(null), [formError, setFormError] = useState<UserMessage | null>(null);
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
    const controller = new AbortController(); setLoading(true); setError(null);
    void (async () => {
      try {
        if (!quoteId) throw new TranslatableError('bookings.newBooking.noQuote');
        const { quote } = await bookingsApi.quote(quoteId, controller.signal);
        const [requestResult, providerResult, locations, all] = await Promise.all([
          bookingsApi.request(quote.serviceRequestId, controller.signal), bookingsApi.provider(quote.providerId, controller.signal), bookingsApi.locations(controller.signal), bookingsApi.all(controller.signal),
        ]);
        if (controller.signal.aborted) return;
        const request = requestResult.serviceRequest;
        const confirmedLocation = request.location
          ?? locations.find(item => item.id === request.locationId);
        if (!confirmedLocation) throw new TranslatableError('bookings.validation.chooseLocation');
        if (request.customerId !== userId) throw new TranslatableError('bookings.newBooking.notYourQuote');
        setExisting(activeBooking(all, userId, request.id, quote.id));
        setData({ quote, request, provider: providerResult.provider, locations: [confirmedLocation] });
        if (!initialized.current) {
          const timeLocked = quote.timeWindowConfirmed === true;
          const proposed = timeLocked || quote.proposedStartAt && quote.proposedEndAt;
          const saved = draft?.userId === userId && draft.quoteId === quoteId ? draft : undefined;
          setStart(timeLocked ? quoteTimeInput(quote.proposedStartAt) : saved?.start ?? localInput(proposed ? quote.proposedStartAt : request.preferredStartAt));
          setEnd(timeLocked ? quoteTimeInput(quote.proposedEndAt) : saved?.end ?? localInput(proposed ? quote.proposedEndAt : request.preferredEndAt));
          setLocationId(request.locationId); initialized.current = true;
        }
      } catch (e) { if (!controller.signal.aborted) setError(e instanceof Error && !(e instanceof TypeError) && e.name !== 'ApiError' ? { error: e } : bookingError(e)); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [quoteId, userId, revision]);
  function selectedTimes(quote: Quote) {
    if (quote.timeWindowConfirmed !== true) return bookingTimes(start, end);
    const startsAt = quote.proposedStartAt, endsAt = quote.proposedEndAt;
    if (!startsAt || !endsAt || !Number.isFinite(Date.parse(startsAt)) || !Number.isFinite(Date.parse(endsAt))) throw new BookingTimeError('invalid', 'bookings.validation.invalidTimes');
    if (Date.parse(startsAt) <= Date.now()) throw new BookingTimeError('past', 'bookings.validation.startInPast');
    if (Date.parse(endsAt) <= Date.parse(startsAt)) throw new BookingTimeError('order', 'bookings.validation.endBeforeStart');
    return { startsAt, endsAt };
  }
  async function reconcile() {
    if (locked.current || !data) return;
    locked.current = true; setBusy(true); setFormError(null);
    try {
      const all = await bookingsApi.all(undefined, true);
      if (!alive.current) return;
      const match = activeBooking(all, userId, data.request.id, quoteId);
      if (match) { attemptPending(false); navigate(`/customer/bookings/${match.id}`, { replace: true }); }
      else { attemptPending(false); setFormError({ key: 'bookings.newBooking.noExistingFound' }); }
    } catch (e) { if (alive.current) setFormError(bookingError(e)); }
    finally { locked.current = false; if (alive.current) setBusy(false); }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!data || locked.current || unresolved || existing) return;
    let times: { startsAt: string; endsAt: string };
    try {
      setFieldErrors({});
      times = selectedTimes(data.quote);
      if (!data.locations.some(l => l.id === locationId)) throw new TranslatableError('bookings.validation.chooseLocation');
    } catch (e) {
      const validStart = !!start && Number.isFinite(new Date(start).getTime()) && localInput(new Date(start).toISOString()) === start;
      const reason = e instanceof BookingTimeError ? e.reason : 'location';
      const field = reason === 'location' ? 'location' : reason === 'order' || (reason === 'invalid' && validStart) ? 'end' : 'start';
      setFieldErrors({ [field]: { error: e } }); setFormError(null); return;
    }
    locked.current = true; setBusy(true); setFormError(null);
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
        setFormError({ key: 'bookings.newBooking.notEligible' }); return;
      }
      times = selectedTimes(q.quote);
      attemptPending(true); sent = true;
      const result = await bookingsApi.create({ quoteId, locationId, ...times });
      if (!alive.current) return;
      attemptPending(false); celebrate(); navigate(`/customer/bookings/${result.booking.id}`, { replace: true });
    } catch (e) {
      if (!alive.current) return;
      if (sent && uncertain(e)) {
        setFormError({ key: 'bookings.newBooking.uncertain' });
        try {
          const all = await bookingsApi.all(undefined, true);
          if (!alive.current) return;
          const match = activeBooking(all, userId, data.request.id, quoteId);
          if (match) { attemptPending(false); navigate(`/customer/bookings/${match.id}`, { replace: true }); }
        } catch { /* Leave the pending marker and require an explicit check. */ }
      } else {
        if (sent) attemptPending(false);
        setFormError(e instanceof Error && e.name === 'Error' ? { error: e } : bookingError(e, { timeWindowConfirmed: data.quote.timeWindowConfirmed === true }));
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
    timeLocked={data?.quote.timeWindowConfirmed === true}
    start={start} end={end} locationId={locationId} setStart={setStart} setEnd={setEnd} locations={data?.locations || []} fieldErrors={fieldErrors}>
    <BookingFailure message={error} retry={() => setRevision(n => n + 1)} />
    {loading && <p role="status">{t('bookings.newBooking.checking')}</p>}
    {!loading && !error && data && <>
      <section className="booking-quote-summary" aria-label={t('bookings.newBooking.acceptedQuote')}><div><h3>{data.request.rawQuery || t('bookings.newBooking.serviceRequest')}</h3><p>{data.provider.businessName}</p></div><strong>{formatMinorCurrency(data.quote.amountMinor, data.quote.currency)} {data.quote.currency}</strong>{(data.quote.message || data.request.description) && <p className="booking-quote-note">{data.quote.message || data.request.description}</p>}</section>
      {existing ? <section><h3>{t('bookings.newBooking.existsTitle')}</h3><p>{t('bookings.newBooking.existsText')}</p><Link className="primary-action" to={`/customer/bookings/${existing.id}`}>{t('bookings.newBooking.viewBooking')}</Link></section> : !eligible ? <p role="alert">{t('bookings.newBooking.ineligible', { requestStatus: t(`bookings.requestStatus.${data.request.status}`), quoteStatus: t(`bookings.quoteStatus.${data.quote.status}`) })}</p> : null}
    </>}
    {formError && <p className="error" role="alert">{userMessageText(formError)}</p>}
    {unresolved && <div role="status"><p>{t('bookings.newBooking.previousPending')}</p><button type="button" disabled={busy} onClick={() => void reconcile()}>{t('bookings.newBooking.checkStatus')}</button></div>}
  </BookingConfirmationModal>;
}
