import { useAuth } from '../auth/AuthContext';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import i18n, { formatLocale } from '../i18n';
import { RequestConversations } from '../components/messages/RequestConversations';
import { categoriesApi } from '../api/categories';
import { locationsApi } from '../api/locations';
import { serviceRequestsApi } from '../api/serviceRequests';
import { supportApi } from '../api/support';
import { ProviderQuoteForm } from '../components/quotes/ProviderQuoteForm';
import type { LayoutOutletContext } from '../components/Layout';
import type { Category, Location, Quote, ServiceRequest } from '../types/api';
import { formatMinorCurrency } from '../utils/currency';
import { TranslatableError, userMessageText, type UserMessage } from '../utils/errors';
import { formatLocationLabel } from '../utils/location';
import { categoryLabel } from '../utils/category';

function dateTimeLabel(value: string | null) {
  return value ? new Date(value).toLocaleString(formatLocale(), { dateStyle: 'long', timeStyle: 'short' }) : i18n.t('requests.shared.notSpecified');
}

function budgetLabel(request: ServiceRequest) {
  const min = request.budgetMinMinor == null ? null : formatMinorCurrency(request.budgetMinMinor, request.currency);
  const max = request.budgetMaxMinor == null ? null : formatMinorCurrency(request.budgetMaxMinor, request.currency);
  if (min && max) return `${min} – ${max}`;
  if (min) return i18n.t('requests.shared.budgetFrom', { amount: min });
  if (max) return i18n.t('requests.shared.budgetUpTo', { amount: max });
  return i18n.t('requests.shared.notSpecified');
}

export function ProviderRequestDetailPage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const { t } = useTranslation();
  const outletContext = useOutletContext<LayoutOutletContext | undefined>();
  const setHasUnreadProviderRequests = outletContext?.setHasUnreadProviderRequests;
  const setHasUnreadProviderBookings = outletContext?.setHasUnreadProviderBookings;
  const [request, setRequest] = useState<ServiceRequest | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<UserMessage | null>(null);
  const [success, setSuccess] = useState<UserMessage | null>(null);
  const [withdrawBusy, setWithdrawBusy] = useState(false);

  const load = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const [requestResponse, quoteResponse, categoryResponse, locationResponse] = await Promise.all([
        serviceRequestsApi.get(id), serviceRequestsApi.listQuotes(id, 1, 1), categoriesApi.list(), locationsApi.list(),
      ]);
      if (requestResponse.serviceRequest.customerId === user?.id) {
        throw new TranslatableError('requests.providerDetail.notInWorkspace');
      }
      setRequest(requestResponse.serviceRequest);
      setQuote(quoteResponse.quotes[0] ?? null);
      setCategories(categoryResponse.categories);
      setLocations(locationResponse.locations);
      setStatus('ready');
    } catch (caught) {
      setError({ error: caught });
      setStatus('error');
    }
  }, [id, user?.id]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!user || !id) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const activity = await supportApi.providerActivityNotifications(user.id, { unreadOnly: true, signal: controller.signal, force: true });
        const matching = activity.requests.filter((notification) => notification.metadata?.requestId === id);
        if (matching.length) await Promise.allSettled(matching.map((notification) => supportApi.markNotificationRead(notification.id)));
        if (controller.signal.aborted) return;
        const latest = matching.length
          ? await supportApi.providerActivityNotifications(user.id, { unreadOnly: true, signal: controller.signal, force: true })
          : activity;
        if (controller.signal.aborted) return;
        setHasUnreadProviderRequests?.(latest.requests.length > 0);
        setHasUnreadProviderBookings?.(latest.bookings.length > 0);
      } catch { /* Notification failures must not affect request details. */ }
    })();
    return () => controller.abort();
  }, [id, user?.id, setHasUnreadProviderRequests, setHasUnreadProviderBookings]);

  const category = useMemo(() => categories.find((item) => item.id === request?.categoryId), [categories, request]);
  const categoryName = category ? categoryLabel(category.name, category.slug) : undefined;
  const locationName = useMemo(() => {
    const found = locations.find((location) => location.id === request?.locationId);
    return found ? formatLocationLabel(found) : undefined;
  }, [locations, request]);

  const quoteSubmitted = (created: Quote) => { setQuote(created); setSuccess({ key: 'requests.providerDetail.quoteSubmitted' }); };
  const withdraw = async () => {
    if (!quote || withdrawBusy || !window.confirm(t('requests.providerDetail.confirmWithdraw'))) return;
    setWithdrawBusy(true); setError(null); setSuccess(null);
    try {
      const response = await serviceRequestsApi.withdrawQuote(quote.id);
      setQuote(response.quote);
      setSuccess({ key: 'requests.providerDetail.quoteWithdrawn' });
    } catch (caught) { setError({ error: caught }); } finally { setWithdrawBusy(false); }
  };

  return <main className="request-page"><div className="request-shell request-shell--detail">
    <Link className="back-link" to="/provider/requests">{t('requests.providerDetail.back')}</Link>
    {success ? <div className="success" role="status">{userMessageText(success)}</div> : null}
    {status === 'loading' ? <section className="request-state" aria-live="polite">{t('requests.providerDetail.loading')}</section> : null}
    {status === 'error' ? <section className="request-state request-state--error" role="alert"><h1>{t('requests.shared.requestUnavailable')}</h1><p>{error && userMessageText(error)}</p><Link className="secondary-action" to="/provider/requests">{t('requests.shared.returnToRequests')}</Link></section> : null}
    {status === 'ready' && request ? <>
      <header className="request-detail-header"><div><p className="business-kicker">{t('requests.providerDetail.kicker')}</p><h1>{request.rawQuery}</h1><p>{t('requests.shared.created', { date: new Date(request.createdAt).toLocaleString(formatLocale()) })}</p></div><span className={`status-chip ${request.status}`}>{t(`requests.requestStatus.${request.status}`)}</span></header>
      <div className="provider-request-detail-layout"><section className="request-detail-card"><h2>{t('requests.shared.requestDetails')}</h2><dl className="request-detail-facts"><div><dt>{t('requests.shared.serviceCategory')}</dt><dd>{categoryName ?? t('requests.shared.notSpecified')}</dd></div><div><dt>{t('requests.shared.location')}</dt><dd>{locationName ?? t('requests.shared.locationUnavailable')}</dd></div><div><dt>{t('requests.shared.budget')}</dt><dd>{budgetLabel(request)}</dd></div><div><dt>{t('requests.shared.urgency')}</dt><dd className="capitalize">{t(`requests.urgency.${request.urgency}`)}</dd></div><div><dt>{t('requests.providerDetail.preferredStart')}</dt><dd>{dateTimeLabel(request.preferredStartAt)}</dd></div><div><dt>{t('requests.providerDetail.preferredEnd')}</dt><dd>{dateTimeLabel(request.preferredEndAt)}</dd></div></dl><div className="request-description"><h3>{t('requests.shared.description')}</h3><p>{request.description || t('requests.providerDetail.noDescription')}</p></div><RequestConversations requestId={id} asProvider /></section>

        <aside className="provider-quote-column">
          {quote ? <section className="request-detail-card provider-own-quote"><div className="card-heading"><div><p className="business-kicker">{t('requests.providerDetail.yourQuote')}</p><h2>{t('requests.providerDetail.quoteDetails')}</h2></div><span className={`status-chip ${quote.status}`}>{t(`requests.quoteStatus.${quote.status}`)}</span></div><strong className="provider-quote-price">{formatMinorCurrency(quote.amountMinor, quote.currency)}</strong><dl><div><dt>{t('requests.shared.description')}</dt><dd>{quote.message || t('requests.shared.noDescription')}</dd></div><div><dt>{t('requests.providerDetail.expires')}</dt><dd>{dateTimeLabel(quote.expiresAt)}</dd></div><div><dt>{t('requests.shared.proposedStart')}</dt><dd>{dateTimeLabel(quote.proposedStartAt)}</dd></div><div><dt>{t('requests.shared.proposedEnd')}</dt><dd>{dateTimeLabel(quote.proposedEndAt)}</dd></div></dl>{quote.status === 'pending' ? <button className="withdraw-quote-button" type="button" onClick={withdraw} disabled={withdrawBusy}>{withdrawBusy ? t('requests.providerDetail.withdrawing') : t('requests.providerDetail.withdrawQuote')}</button> : null}{error ? <p className="error" role="alert">{userMessageText(error)}</p> : null}</section> : <section className="request-detail-card"><ProviderQuoteForm request={request} onSubmitted={quoteSubmitted} /></section>}
        </aside>
      </div>
    </> : null}
  </div></main>;
}
