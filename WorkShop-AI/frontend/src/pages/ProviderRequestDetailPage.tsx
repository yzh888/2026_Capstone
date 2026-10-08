import { useAuth } from '../auth/AuthContext';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { RequestConversations } from '../components/messages/RequestConversations';
import { categoriesApi } from '../api/categories';
import { locationsApi } from '../api/locations';
import { serviceRequestsApi } from '../api/serviceRequests';
import { supportApi } from '../api/support';
import { ProviderQuoteForm } from '../components/quotes/ProviderQuoteForm';
import type { LayoutOutletContext } from '../components/Layout';
import type { Category, Location, Quote, ServiceRequest } from '../types/api';
import { formatMinorCurrency } from '../utils/currency';
import { messageForError } from '../utils/errors';
import { formatLocationLabel } from '../utils/location';

function dateTimeLabel(value: string | null) {
  return value ? new Date(value).toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' }) : 'Not specified';
}

function budgetLabel(request: ServiceRequest) {
  const min = request.budgetMinMinor == null ? null : formatMinorCurrency(request.budgetMinMinor, request.currency);
  const max = request.budgetMaxMinor == null ? null : formatMinorCurrency(request.budgetMaxMinor, request.currency);
  if (min && max) return `${min} – ${max}`;
  if (min) return `From ${min}`;
  if (max) return `Up to ${max}`;
  return 'Not specified';
}

export function ProviderRequestDetailPage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const outletContext = useOutletContext<LayoutOutletContext | undefined>();
  const setHasUnreadProviderRequests = outletContext?.setHasUnreadProviderRequests;
  const setHasUnreadProviderBookings = outletContext?.setHasUnreadProviderBookings;
  const [ownRequest, setOwnRequest] = useState(false);
  const [request, setRequest] = useState<ServiceRequest | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [withdrawBusy, setWithdrawBusy] = useState(false);

  const load = useCallback(async () => {
    setStatus('loading');
    setOwnRequest(false);
    setError('');
    try {
      const [requestResponse, quoteResponse, categoryResponse, locationResponse] = await Promise.all([
        serviceRequestsApi.get(id), serviceRequestsApi.listQuotes(id, 1, 1), categoriesApi.list(), locationsApi.list(),
      ]);
      if (requestResponse.serviceRequest.customerId === user?.id) {
        setOwnRequest(true); setRequest(null); setQuote(null); setStatus('ready'); return;
      }
      setRequest(requestResponse.serviceRequest);
      setQuote(quoteResponse.quotes[0] ?? null);
      setCategories(categoryResponse.categories);
      setLocations(locationResponse.locations);
      setStatus('ready');
    } catch (caught) {
      setError(messageForError(caught));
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

  const categoryName = useMemo(() => categories.find((category) => category.id === request?.categoryId)?.name, [categories, request]);
  const locationName = useMemo(() => {
    const found = locations.find((location) => location.id === request?.locationId);
    return found ? formatLocationLabel(found) : undefined;
  }, [locations, request]);

  const quoteSubmitted = (created: Quote) => { setQuote(created); setSuccess('Quote submitted successfully.'); };
  const withdraw = async () => {
    if (!quote || withdrawBusy || !window.confirm('Withdraw this quote? This action cannot be undone.')) return;
    setWithdrawBusy(true); setError(''); setSuccess('');
    try {
      const response = await serviceRequestsApi.withdrawQuote(quote.id);
      setQuote(response.quote);
      setSuccess('Quote withdrawn successfully.');
    } catch (caught) { setError(messageForError(caught)); } finally { setWithdrawBusy(false); }
  };

  return <main className="request-page"><div className="request-shell request-shell--detail">
    <Link className="back-link" to="/provider/requests">← Back to available requests</Link>
    {success ? <div className="success" role="status">{success}</div> : null}
    {status === 'loading' ? <section className="request-state" aria-live="polite">Loading public request…</section> : null}
    {status === 'error' ? <section className="request-state request-state--error" role="alert"><h1>Request unavailable</h1><p>{error}</p><Link className="secondary-action" to="/provider/requests">Return to requests</Link></section> : null}
    {status === 'ready' && ownRequest ? <section className="request-state" role="status"><h1>This is your customer request</h1><p>Open your customer workspace to review the quotes you received.</p><Link to={`/customer/requests/${id}`}>Switch to Customer and view request</Link></section> : null}
    {status === 'ready' && request ? <>
      <header className="request-detail-header"><div><p className="business-kicker">Public service request</p><h1>{request.rawQuery}</h1><p>Created {new Date(request.createdAt).toLocaleString()}</p></div><span className={`status-chip ${request.status}`}>{request.status}</span></header>
      <div className="provider-request-detail-layout"><section className="request-detail-card"><h2>Request details</h2><dl className="request-detail-facts"><div><dt>Service category</dt><dd>{categoryName ?? 'Not specified'}</dd></div><div><dt>Location</dt><dd>{locationName ?? 'Location unavailable'}</dd></div><div><dt>Budget</dt><dd>{budgetLabel(request)}</dd></div><div><dt>Urgency</dt><dd className="capitalize">{request.urgency}</dd></div><div><dt>Preferred start</dt><dd>{dateTimeLabel(request.preferredStartAt)}</dd></div><div><dt>Preferred end</dt><dd>{dateTimeLabel(request.preferredEndAt)}</dd></div></dl><div className="request-description"><h3>Description</h3><p>{request.description || 'No additional description was provided.'}</p></div><RequestConversations requestId={id} asProvider /></section>

        <aside className="provider-quote-column">
          {quote ? <section className="request-detail-card provider-own-quote"><div className="card-heading"><div><p className="business-kicker">Your quote</p><h2>Quote details</h2></div><span className={`status-chip ${quote.status}`}>{quote.status}</span></div><strong className="provider-quote-price">{formatMinorCurrency(quote.amountMinor, quote.currency)}</strong><dl><div><dt>Description</dt><dd>{quote.message || 'No description provided.'}</dd></div><div><dt>Expires</dt><dd>{dateTimeLabel(quote.expiresAt)}</dd></div><div><dt>Proposed start</dt><dd>{dateTimeLabel(quote.proposedStartAt)}</dd></div><div><dt>Proposed end</dt><dd>{dateTimeLabel(quote.proposedEndAt)}</dd></div></dl>{quote.status === 'pending' ? <button className="withdraw-quote-button" type="button" onClick={withdraw} disabled={withdrawBusy}>{withdrawBusy ? 'Withdrawing…' : 'Withdraw Quote'}</button> : null}{error ? <p className="error" role="alert">{error}</p> : null}</section> : <section className="request-detail-card"><ProviderQuoteForm request={request} onSubmitted={quoteSubmitted} /></section>}
        </aside>
      </div>
    </> : null}
  </div></main>;
}
