import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import i18n, { formatLocale } from '../i18n';
import { useAuth } from '../auth/AuthContext';
import { categoriesApi } from '../api/categories';
import { locationsApi } from '../api/locations';
import { serviceRequestsApi } from '../api/serviceRequests';
import { supportApi } from '../api/support';
import type { Category, Location, Pagination, Quote, ServiceRequest } from '../types/api';
import { formatMinorCurrency } from '../utils/currency';
import { userMessageText, type UserMessage } from '../utils/errors';
import { formatLocationLabel } from '../utils/location';
import { categoryLabel } from '../utils/category';

type ProviderRequestFilter = 'available' | 'quoted' | 'closed';
interface RequestWithQuote { request: ServiceRequest; quote: Quote | null }
const PAGE_SIZE = 10;

function requestBudget(request: ServiceRequest) {
  const min = request.budgetMinMinor == null ? null : formatMinorCurrency(request.budgetMinMinor, request.currency);
  const max = request.budgetMaxMinor == null ? null : formatMinorCurrency(request.budgetMaxMinor, request.currency);
  if (min && max) return `${min} – ${max}`;
  if (min) return i18n.t('requests.shared.budgetFrom', { amount: min });
  if (max) return i18n.t('requests.shared.budgetUpTo', { amount: max });
  return i18n.t('requests.shared.notSpecified');
}

function requestSchedule(request: ServiceRequest) {
  if (!request.preferredStartAt) return i18n.t('requests.shared.flexible');
  const start = new Date(request.preferredStartAt);
  const startLabel = start.toLocaleString(formatLocale(), { dateStyle: 'medium', timeStyle: 'short' });
  if (!request.preferredEndAt) return startLabel;
  const end = new Date(request.preferredEndAt).toLocaleTimeString(formatLocale(), { hour: '2-digit', minute: '2-digit' });
  return `${startLabel}–${end}`;
}

export function ProviderRequestsPage() {
  const { user } = useAuth();
  const { t } = useTranslation();
  const [filter, setFilter] = useState<ProviderRequestFilter>('available');
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const [items, setItems] = useState<RequestWithQuote[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<UserMessage | null>(null);
  const [unreadRequestIds, setUnreadRequestIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    setUnreadRequestIds(new Set());
    if (!user) return;
    const controller = new AbortController();
    void supportApi.providerActivityNotifications(user.id, { unreadOnly: true, signal: controller.signal, force: true })
      .then(({ requests }) => {
        if (!controller.signal.aborted) setUnreadRequestIds(new Set(requests.flatMap((notification) =>
          typeof notification.metadata?.requestId === 'string' ? [notification.metadata.requestId] : [])));
      })
      .catch(() => { /* Notification hints must not affect the request list. */ });
    return () => controller.abort();
  }, [user?.id]);

  useEffect(() => {
    let active = true;
    setStatus('loading');
    setError(null);
    Promise.all([serviceRequestsApi.list(page, PAGE_SIZE, filter === 'closed' ? 'closed' : undefined), categoriesApi.list(), locationsApi.list()])
      .then(async ([requestResponse, categoryResponse, locationResponse]) => {
        const providerRequests = requestResponse.serviceRequests.filter((request) => request.customerId !== user?.id);
        const quoteResponses = await Promise.all(providerRequests.map((request) => serviceRequestsApi.listQuotes(request.id, 1, 1)));
        if (!active) return;
        setItems(providerRequests.map((request, index) => ({ request, quote: quoteResponses[index].quotes[0] ?? null })));
        setPagination(requestResponse.pagination);
        setCategories(categoryResponse.categories);
        setLocations(locationResponse.locations);
        setStatus('ready');
      }).catch((caught) => {
        if (!active) return;
        setError({ error: caught });
        setStatus('error');
      });
    return () => { active = false; };
  }, [filter, page, reloadKey, user?.id]);

  const visibleItems = filter === 'closed'
    ? items
    : items.filter((item) => item.request.status !== 'closed' && (filter === 'quoted' ? Boolean(item.quote) : !item.quote));
  const categoriesById = useMemo(() => new Map(categories.map((category) => [category.id, category])), [categories]);
  const locationNames = useMemo(() => new Map(locations.map((location) => [location.id, formatLocationLabel(location)])), [locations]);

  const requestCategoryLabel = (request: ServiceRequest) => {
    const category = request.categoryId ? categoriesById.get(request.categoryId) : undefined;
    return category ? categoryLabel(category.name, category.slug) : undefined;
  };

  const changeFilter = (next: ProviderRequestFilter) => { setFilter(next); setPage(1); };

  return <main className="request-page provider-requests-page"><div className="request-shell">
    <header className="request-page-header"><div><p className="business-kicker">{t('requests.providerList.kicker')}</p><h1>{t('requests.providerList.title')}</h1><p>{t('requests.providerList.subtitle')}</p></div></header>
    <nav className="request-filter-tabs" aria-label={t('requests.providerList.filterLabel')}>
      <button type="button" className={filter === 'available' ? 'active' : ''} onClick={() => changeFilter('available')}>{t('requests.providerList.filterAvailable')}</button>
      <button type="button" className={filter === 'quoted' ? 'active' : ''} onClick={() => changeFilter('quoted')}>{t('requests.providerList.filterQuoted')}</button>
      <button type="button" className={filter === 'closed' ? 'active' : ''} onClick={() => changeFilter('closed')}>{t('requests.providerList.filterClosed')}</button>
    </nav>

    {status === 'loading' ? <section className="request-state" aria-live="polite">{t('requests.providerList.loading')}</section> : null}
    {status === 'error' ? <section className="request-state request-state--error" role="alert"><h2>{t('requests.providerList.loadError')}</h2><p>{error && userMessageText(error)}</p><button className="secondary-action" type="button" onClick={() => setReloadKey((current) => current + 1)}>{t('requests.shared.tryAgain')}</button></section> : null}
    {status === 'ready' && visibleItems.length === 0 ? <section className="request-state"><span className="request-state-icon" aria-hidden="true">Q</span><h2>{filter === 'closed' ? t('requests.providerList.emptyClosedTitle', { defaultValue: 'No closed requests on this page' }) : filter === 'quoted' ? t('requests.providerList.emptyQuotedTitle') : t('requests.providerList.emptyAvailableTitle')}</h2><p>{filter === 'closed' ? t('requests.providerList.emptyClosedBody', { defaultValue: 'Declined and otherwise closed requests will appear here.' }) : filter === 'quoted' ? t('requests.providerList.emptyQuotedBody') : t('requests.providerList.emptyAvailableBody')}</p></section> : null}

    {status === 'ready' && visibleItems.length > 0 ? <div className="request-list">
      {visibleItems.map(({ request, quote }) => <article className="request-card provider-request-card" key={request.id}>
        <div className="request-card-top"><div><p>{requestCategoryLabel(request) ?? t('requests.shared.serviceRequest')}</p><h2><Link to={`/provider/requests/${request.id}`}><span className="status-row">{request.rawQuery}{unreadRequestIds.has(request.id) && <span className="message-unread-dot" aria-hidden="true" />}</span></Link></h2></div><div className="provider-request-statuses"><span className={`status-chip ${request.status}`}>{t(`requests.requestStatus.${request.status}`)}</span>{request.providerResponseStatus && request.providerResponseStatus !== 'pending' ? <span className={`status-chip ${request.providerResponseStatus === 'needs_information' ? 'needs-information' : request.providerResponseStatus}`}>{t(`requests.providerResponseStatus.${request.providerResponseStatus}`)}</span> : null}{quote ? <span className={`status-chip ${quote.status}`}>{t('requests.providerList.quotedStatus', { status: t(`requests.quoteStatus.${quote.status}`) })}</span> : null}</div></div>
        <p className="provider-request-description">{request.description || t('requests.providerList.noDescription')}</p>
        <dl className="request-card-facts"><div><dt>{t('requests.shared.location')}</dt><dd>{locationNames.get(request.locationId) ?? t('requests.shared.locationUnavailable')}</dd></div><div><dt>{t('requests.shared.preferredTime')}</dt><dd>{requestSchedule(request)}</dd></div><div><dt>{t('requests.shared.budget')}</dt><dd>{requestBudget(request)}</dd></div><div><dt>{t('requests.shared.urgency')}</dt><dd className="capitalize">{t(`requests.urgency.${request.urgency}`)}</dd></div></dl>
        <footer><span>{t('requests.shared.created', { date: new Date(request.createdAt).toLocaleDateString(formatLocale()) })}</span><Link to={`/provider/requests/${request.id}`}>{quote ? t('requests.providerList.viewQuote') : t('requests.providerList.reviewAndQuote')} →</Link></footer>
      </article>)}
    </div> : null}

    {status === 'ready' && pagination && pagination.totalPages > 1 ? <nav className="request-pagination" aria-label={t('requests.shared.requestPages')}><button type="button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>{t('requests.shared.previous')}</button><span>{t('requests.shared.pageOf', { page: pagination.page, total: pagination.totalPages })}</span><button type="button" disabled={page >= pagination.totalPages} onClick={() => setPage((current) => current + 1)}>{t('requests.shared.next')}</button></nav> : null}
  </div></main>;
}
