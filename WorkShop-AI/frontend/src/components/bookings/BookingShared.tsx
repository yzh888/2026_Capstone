import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../auth/AuthContext';
import { bookingsApi } from '../../api/bookings';
import { supportApi } from '../../api/support';
import type { Booking, Conversation, ProviderProfile, ServiceRequest } from '../../types/api';
import { bookingConversations, bookingError, bookingLabel, bookingTime, inputTimezone, ownsBooking, type BookingRole } from '../../utils/booking';
import { formatMinorCurrency } from '../../utils/currency';
import { userMessageText, type UserMessage } from '../../utils/errors';
import { ServiceThumbnail } from '../ServiceThumbnail';
import { useServiceImages } from '../../hooks/useServiceImages';

// Each load uses the full authorized collection (briefly cached); errors never masquerade
// as empty data. A failed page rejects the entire refresh.
export function useBookings(role: BookingRole) {
  const { user } = useAuth();
  const [state, setState] = useState<{ userId?: string; role?: BookingRole; items?: Booking[]; error?: UserMessage; loading: boolean }>({ loading: true });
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
  const current = state.userId === user?.id && state.role === role;
  return { items: current ? state.items : undefined, error: current ? state.error : undefined, loading: !current || state.loading, refresh };
}
export function BookingShell({ title, role, children }: { title: string; role: BookingRole; children: ReactNode }) {
  const { t } = useTranslation();
  return <main className="booking-page"><div className="booking-shell"><Link className="back-link" to={`/${role}/bookings`}>{t('bookings.shell.allBookings')}</Link><p className="business-kicker">{role === 'customer' ? t('bookings.shell.customerWorkspace') : t('bookings.shell.providerWorkspace')}</p><h1>{title}</h1>{children}</div></main>;
}
export function BookingFailure({ message, retry }: { message?: UserMessage | null; retry: () => void }) {
  const { t } = useTranslation();
  return message ? <div className="error" role="alert"><p>{userMessageText(message)}</p><button type="button" className="secondary-action" onClick={retry}>{t('bookings.shell.tryAgain')}</button></div> : null;
}
export function BookingFacts({ booking: b }: { booking: Booking }) {
  const { t } = useTranslation();
  return <dl className="booking-facts"><div><dt>{t('bookings.facts.status')}</dt><dd><span className={`status-chip ${b.status}`}>{bookingLabel(b.status)}</span></dd></div><div><dt>{t('bookings.facts.agreedAmount')}</dt><dd>{formatMinorCurrency(b.agreedPriceMinor, b.currency)} ({b.currency})</dd></div><div><dt>{t('bookings.facts.start', { timeZone: inputTimezone })}</dt><dd>{bookingTime(b.startsAt)}</dd></div><div><dt>{t('bookings.facts.end', { timeZone: inputTimezone })}</dt><dd>{bookingTime(b.endsAt)}</dd></div><div className="booking-reference"><dt>{t('bookings.facts.requestRef')}</dt><dd title={b.serviceRequestId}>{t('bookings.facts.requestRefValue', { ref: b.serviceRequestId.slice(0, 8) })}</dd></div><div className="booking-reference"><dt>{t('bookings.facts.bookingRef')}</dt><dd title={b.id}>{t('bookings.facts.bookingRefValue', { ref: b.id.slice(0, 8) })}</dd></div></dl>;
}
export type BookingMetadata = { providers: Map<string, ProviderProfile>; requests: Map<string, ServiceRequest>; serviceImages: Map<string, string>; loading: boolean };
export function useBookingMetadata(bookings: Booking[] | undefined, role: BookingRole): BookingMetadata {
  const serviceImages = useServiceImages(bookings || []);
  const [state, setState] = useState<Omit<BookingMetadata, 'serviceImages'>>({ providers: new Map(), requests: new Map(), loading: Boolean(bookings) });
  const key = bookings?.map((item) => item.id).join(',') || '';
  useEffect(() => {
    if (!bookings?.length) { setState({ providers: new Map(), requests: new Map(), loading: false }); return; }
    const controller = new AbortController();
    setState((current) => ({ ...current, loading: true, error: undefined }));
    const providerIds = role === 'customer' ? [...new Set(bookings.map((item) => item.providerId))] : [];
    const requestIds = [...new Set(bookings.map((item) => item.serviceRequestId))];
    // Provider and request details enrich an already-authorised booking. A deleted
    // historical request must not make the successfully loaded booking list look failed.
    void Promise.all([
      Promise.allSettled(providerIds.map((id) => bookingsApi.provider(id, controller.signal))),
      Promise.allSettled(requestIds.map((id) => bookingsApi.request(id, controller.signal))),
    ]).then(([providerResults, requestResults]) => {
      if (controller.signal.aborted) return;
      const providerEntries = providerIds.flatMap((id, index) => providerResults[index].status === 'fulfilled' ? [[id, providerResults[index].value.provider] as const] : []);
      const requestEntries = requestIds.flatMap((id, index) => requestResults[index].status === 'fulfilled' ? [[id, requestResults[index].value.serviceRequest] as const] : []);
      setState({ providers: new Map(providerEntries), requests: new Map(requestEntries), loading: false });
    }).catch(() => { if (!controller.signal.aborted) setState({ providers: new Map(), requests: new Map(), loading: false }); });
    return () => controller.abort();
  }, [key, role]);
  return { ...state, serviceImages };
}
export function BookingCard({ booking: b, role, metadata, unread = false }: { booking: Booking; role: BookingRole; metadata?: BookingMetadata; unread?: boolean }) {
  const { t } = useTranslation();
  const provider = metadata?.providers.get(b.providerId);
  const request = metadata?.requests.get(b.serviceRequestId);
  const name = role === 'customer' ? provider?.businessName || t('bookings.card.serviceProvider') : t('bookings.card.customer');
  const summary = request?.rawQuery || t('bookings.card.serviceBooking');
  const content = <div className="service-card-content"><div className="booking-card-heading"><div><h2 title={name}><Link to={`/${role}/bookings/${b.id}`}><span className="status-row">{name}{unread && <span className="message-unread-dot" aria-hidden="true" />}</span></Link></h2><p className="booking-summary" title={summary}>{summary}</p></div><span className={`status-chip ${b.status}`}>{bookingLabel(b.status)}</span></div><dl className="booking-card-facts"><div><dt>{t('bookings.card.when')}</dt><dd>{bookingTime(b.startsAt)}</dd></div><div><dt>{t('bookings.card.amount')}</dt><dd>{formatMinorCurrency(b.agreedPriceMinor, b.currency)}</dd></div></dl><div className="booking-card-footer"><span className="booking-reference" title={b.id}>{t('bookings.facts.bookingRefValue', { ref: b.id.slice(0, 8) })}</span><Link className="booking-card-link" to={`/${role}/bookings/${b.id}`}>{t('bookings.card.viewBooking')}</Link></div></div>;
  return <article className="booking-card">{role === 'customer'
    ? <div className="service-card-layout"><ServiceThumbnail imageUrl={b.serviceId ? metadata?.serviceImages.get(b.serviceId) : undefined} label={summary} />{content}</div>
    : content}</article>;
}
export function UpcomingBookings({ role }: { role: BookingRole }) {
  const { t } = useTranslation();
  const { items, loading, error, refresh } = useBookings(role);
  const upcoming = items?.filter(b => ['pending', 'confirmed', 'in_progress'].includes(b.status) && new Date(b.endsAt).getTime() > Date.now()).sort((a, b) => a.startsAt.localeCompare(b.startsAt)).slice(0, 3);
  const metadata = useBookingMetadata(upcoming, role);
  return <div className="booking-upcoming"><Link to={`/${role}/bookings`}>{t('bookings.upcoming.viewAll')}</Link><BookingFailure message={error} retry={refresh} />{!items && loading && <p role="status">{t('bookings.list.loading')}</p>}{upcoming?.length === 0 && <p>{t('bookings.upcoming.none')}</p>}{upcoming?.map(b => <BookingCard key={b.id} booking={b} role={role} metadata={metadata} />)}</div>;
}
export function BookingContact({ booking, role }: { booking: Booking; role: BookingRole }) {
  const { t } = useTranslation();
  const [items, setItems] = useState<Conversation[]>();
  const [opened, setOpened] = useState(false);
  const [error, setError] = useState<UserMessage | null>(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!opened) return;
    const controller = new AbortController(); setItems(undefined); setError(null);
    supportApi.listAll(controller.signal, revision > 0).then(all => { if (!controller.signal.aborted) setItems(bookingConversations(all, booking)); }).catch(e => { if (!controller.signal.aborted) setError(bookingError(e)); });
    return () => controller.abort();
  }, [booking.id, booking.customerId, booking.providerId, booking.serviceRequestId, revision, opened]);
  return <section className="booking-card"><h2>{role === 'customer' ? t('bookings.contact.titleProvider') : t('bookings.contact.titleCustomer')}</h2>{!opened && <button type="button" className="secondary-action" onClick={() => setOpened(true)}>{t('bookings.contact.find')}</button>}<BookingFailure message={error} retry={() => setRevision(n => n + 1)} />{opened && !items && !error && <p role="status">{t('bookings.contact.checking')}</p>}{items?.map(c => <p key={c.id}><Link to={`/${role}/messages/${c.id}`}>{t('bookings.contact.open', { ref: c.id.slice(0, 8) })}</Link></p>)}{items?.length === 0 && <p>{t('bookings.contact.none')}</p>}<p className="booking-muted">{t('bookings.contact.note')}</p></section>;
}
