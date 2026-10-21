import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { categoriesApi } from '../api/categories';
import { locationsApi } from '../api/locations';
import { serviceRequestsApi } from '../api/serviceRequests';
import { supportApi } from '../api/support';
import type { Category, Location, Pagination, Quote, ServiceRequest } from '../types/api';
import { formatMinorCurrency } from '../utils/currency';
import { messageForError } from '../utils/errors';
import { formatLocationLabel } from '../utils/location';

type ProviderRequestFilter = 'available' | 'quoted' | 'closed';
interface RequestWithQuote { request: ServiceRequest; quote: Quote | null }
const PAGE_SIZE = 10;

function requestBudget(request: ServiceRequest) {
  const min = request.budgetMinMinor == null ? null : formatMinorCurrency(request.budgetMinMinor, request.currency);
  const max = request.budgetMaxMinor == null ? null : formatMinorCurrency(request.budgetMaxMinor, request.currency);
  if (min && max) return `${min} – ${max}`;
  if (min) return `From ${min}`;
  if (max) return `Up to ${max}`;
  return 'Not specified';
}

function requestSchedule(request: ServiceRequest) {
  if (!request.preferredStartAt) return 'Flexible';
  const start = new Date(request.preferredStartAt);
  const startLabel = start.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  if (!request.preferredEndAt) return startLabel;
  const end = new Date(request.preferredEndAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  return `${startLabel}–${end}`;
}

export function ProviderRequestsPage() {
  const { user } = useAuth();
  const [filter, setFilter] = useState<ProviderRequestFilter>('available');
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const [items, setItems] = useState<RequestWithQuote[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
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
    setError('');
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
        setError(messageForError(caught));
        setStatus('error');
      });
    return () => { active = false; };
  }, [filter, page, reloadKey, user?.id]);

  const visibleItems = filter === 'closed'
    ? items
    : items.filter((item) => item.request.status !== 'closed' && (filter === 'quoted' ? Boolean(item.quote) : !item.quote));
  const categoryNames = useMemo(() => new Map(categories.map((category) => [category.id, category.name])), [categories]);
  const locationNames = useMemo(() => new Map(locations.map((location) => [location.id, formatLocationLabel(location)])), [locations]);

  const changeFilter = (next: ProviderRequestFilter) => { setFilter(next); setPage(1); };

  return <main className="request-page provider-requests-page"><div className="request-shell">
    <header className="request-page-header"><div><p className="business-kicker">Provider workspace</p><h1>Available requests</h1><p>Browse public service requests and decide where your business can help.</p></div></header>
    <nav className="request-filter-tabs" aria-label="Filter service requests">
      <button type="button" className={filter === 'available' ? 'active' : ''} onClick={() => changeFilter('available')}>Available / Open</button>
      <button type="button" className={filter === 'quoted' ? 'active' : ''} onClick={() => changeFilter('quoted')}>Quoted</button>
      <button type="button" className={filter === 'closed' ? 'active' : ''} onClick={() => changeFilter('closed')}>Closed</button>
    </nav>

    {status === 'loading' ? <section className="request-state" aria-live="polite">Loading public requests…</section> : null}
    {status === 'error' ? <section className="request-state request-state--error" role="alert"><h2>We couldn't load requests</h2><p>{error}</p><button className="secondary-action" type="button" onClick={() => setReloadKey((current) => current + 1)}>Try again</button></section> : null}
    {status === 'ready' && visibleItems.length === 0 ? <section className="request-state"><span className="request-state-icon" aria-hidden="true">Q</span><h2>{filter === 'closed' ? 'No closed requests on this page' : filter === 'quoted' ? 'No quoted requests on this page' : 'No available requests on this page'}</h2><p>{filter === 'closed' ? 'Declined and otherwise closed requests will appear here.' : filter === 'quoted' ? 'Requests you quote will be shown here using your real quote records.' : 'Try another page or check again later.'}</p></section> : null}

    {status === 'ready' && visibleItems.length > 0 ? <div className="request-list">
      {visibleItems.map(({ request, quote }) => <article className="request-card provider-request-card" key={request.id}>
        <div className="request-card-top"><div><p>{request.categoryId ? categoryNames.get(request.categoryId) ?? 'Service request' : 'Service request'}</p><h2><Link to={`/provider/requests/${request.id}`}><span className="status-row">{request.rawQuery}{unreadRequestIds.has(request.id) && <span className="message-unread-dot" aria-hidden="true" />}</span></Link></h2></div><div className="provider-request-statuses"><span className={`status-chip ${request.status}`}>{request.status}</span>{request.providerResponseStatus && request.providerResponseStatus !== 'pending' ? <span className={`status-chip ${request.providerResponseStatus === 'needs_information' ? 'needs-information' : request.providerResponseStatus}`}>{request.providerResponseStatus === 'needs_information' ? 'Information requested' : 'Declined'}</span> : null}{quote ? <span className={`status-chip ${quote.status}`}>Quoted · {quote.status}</span> : null}</div></div>
        <p className="provider-request-description">{request.description || 'No additional description provided.'}</p>
        <dl className="request-card-facts"><div><dt>Location</dt><dd>{locationNames.get(request.locationId) ?? 'Location unavailable'}</dd></div><div><dt>Preferred time</dt><dd>{requestSchedule(request)}</dd></div><div><dt>Budget</dt><dd>{requestBudget(request)}</dd></div><div><dt>Urgency</dt><dd className="capitalize">{request.urgency}</dd></div></dl>
        <footer><span>Created {new Date(request.createdAt).toLocaleDateString()}</span><Link to={`/provider/requests/${request.id}`}>{quote ? 'View your quote' : 'Review and quote'} →</Link></footer>
      </article>)}
    </div> : null}

    {status === 'ready' && pagination && pagination.totalPages > 1 ? <nav className="request-pagination" aria-label="Request pages"><button type="button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Previous</button><span>Page {pagination.page} of {pagination.totalPages}</span><button type="button" disabled={page >= pagination.totalPages} onClick={() => setPage((current) => current + 1)}>Next</button></nav> : null}
  </div></main>;
}
