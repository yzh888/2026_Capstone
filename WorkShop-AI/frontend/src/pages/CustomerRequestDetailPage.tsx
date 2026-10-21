import { QuoteBookingLink } from '../components/bookings/QuoteBookingLink';
import { useAuth } from '../auth/AuthContext';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { categoriesApi } from '../api/categories';
import { locationsApi } from '../api/locations';
import { providerApi } from '../api/provider';
import { serviceRequestsApi } from '../api/serviceRequests';
import { supportApi } from '../api/support';
import { QuoteDecisionDialog } from '../components/quotes/QuoteDecisionDialog';
import type { Category, Location, ProviderProfile, Quote, ServiceRequest } from '../types/api';
import { formatMinorCurrency } from '../utils/currency';
import { messageForError } from '../utils/errors';
import { formatLocationLabel } from '../utils/location';

interface RouteState { successMessage?: string }
interface Decision { action: 'accept' | 'reject'; quote: Quote }

function displayDateTime(value: string | null) {
  if (!value) return 'Not specified';
  return new Date(value).toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' });
}

function displayBudget(request: ServiceRequest) {
  const min = request.budgetMinMinor == null ? null : formatMinorCurrency(request.budgetMinMinor, request.currency);
  const max = request.budgetMaxMinor == null ? null : formatMinorCurrency(request.budgetMaxMinor, request.currency);
  if (min && max) return `${min} – ${max}`;
  if (min) return `From ${min}`;
  if (max) return `Up to ${max}`;
  return 'Not specified';
}

function isPastExpiry(quote: Quote) {
  return Boolean(quote.expiresAt && new Date(quote.expiresAt) <= new Date());
}

export function CustomerRequestDetailPage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const decisionLock = useRef(false);
  const contactLock = useRef<string | null>(null);
  const decisionScope = useRef({ id, userId: user?.id });
  decisionScope.current = { id, userId: user?.id };
  const mounted = useRef(true);
  const contactController = useRef<AbortController | null>(null);
  const informationController = useRef<AbortController | null>(null);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; contactController.current?.abort(); informationController.current?.abort(); }; }, []);
  const routeSuccess = (location.state as RouteState | null)?.successMessage;
  const [request, setRequest] = useState<ServiceRequest | null>(null);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [quoteTotal, setQuoteTotal] = useState(0);
  const [providers, setProviders] = useState<Map<string, ProviderProfile>>(new Map());
  const [categories, setCategories] = useState<Category[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(routeSuccess ?? '');
  const [decision, setDecision] = useState<Decision | null>(null);
  const [decisionBusy, setDecisionBusy] = useState(false);
  const [decisionError, setDecisionError] = useState('');
  const [closeBusy, setCloseBusy] = useState(false);
  const [referenceMessage, setReferenceMessage] = useState('');
  const [referenceBusy, setReferenceBusy] = useState(false);
  const [referenceError, setReferenceError] = useState('');
  const [contactingProviderId, setContactingProviderId] = useState<string | null>(null);
  const [contactError, setContactError] = useState<{ providerId: string; message: string } | null>(null);
  const [informationReplyBusy, setInformationReplyBusy] = useState(false);
  const [informationReplyError, setInformationReplyError] = useState('');

  const load = useCallback(async (showLoading = true) => {
    if (showLoading) setStatus('loading');
    setError('');
    try {
      const [requestResponse, categoryResponse, locationResponse, quoteResponse] = await Promise.all([
        serviceRequestsApi.get(id),
        categoriesApi.list(),
        locationsApi.list(),
        (async () => {
          const first = await serviceRequestsApi.listQuotes(id, 1, 100);
          const all = new Map(first.quotes.map(q => [q.id, q]));
          for (let page = 2; page <= first.pagination.totalPages; page++) {
            const result = await serviceRequestsApi.listQuotes(id, page, 100);
            result.quotes.forEach(q => all.set(q.id, q));
          }
          return { quotes: [...all.values()], pagination: first.pagination };
        })(),
      ]);
      if (requestResponse.serviceRequest.customerId !== user?.id) throw new Error('This request is not available in your customer workspace.');
      const uniqueProviderIds = [...new Set(quoteResponse.quotes.map((quote) => quote.providerId))];
      const providerResponses = await Promise.all(uniqueProviderIds.map((providerId) => providerApi.getPublic(providerId)));
      setRequest(requestResponse.serviceRequest);
      setCategories(categoryResponse.categories);
      setLocations(locationResponse.locations);
      setQuotes(quoteResponse.quotes);
      setQuoteTotal(quoteResponse.pagination.total);
      setProviders(new Map(providerResponses.map(({ provider }) => [provider.id, provider])));
      setStatus('ready');
      return true;
    } catch (caught) {
      setError(messageForError(caught));
      if (showLoading) setStatus('error');
      return false;
    }
  }, [id, user?.id]);

  useEffect(() => { void load(); }, [load]);

  const categoryName = useMemo(() => categories.find((category) => category.id === request?.categoryId)?.name, [categories, request]);
  const locationName = useMemo(() => {
    const match = locations.find((item) => item.id === request?.locationId);
    return match ? formatLocationLabel(match) : undefined;
  }, [locations, request]);
  const acceptedQuote = quotes.find((quote) => quote.status === 'accepted');
  const canClose = request && ['open', 'matched', 'quoted'].includes(request.status);
  const canRequestReference = Boolean(request?.providerId) && Boolean(request && ['open', 'quoted'].includes(request.status));

  const confirmDecision = async () => {
    if (!decision || decisionBusy || decisionLock.current) return;
    decisionLock.current = true;
    const scope = decisionScope.current;
    setDecisionBusy(true);
    setDecisionError('');
    try {
      if (decision.action === 'accept') {
        await serviceRequestsApi.acceptQuote(decision.quote.id);
        if (!mounted.current || scope.id !== decisionScope.current.id || scope.userId !== decisionScope.current.userId) return;
        setDecision(null);
        navigate(`/customer/bookings/new?quoteId=${encodeURIComponent(decision.quote.id)}`);
        return;
      }
      await serviceRequestsApi.rejectQuote(decision.quote.id);
      const refreshed = await load(false);
      if (!refreshed) {
        setDecisionError('The decision was saved, but the latest request data could not be loaded. Refresh the page.');
        return;
      }
      setSuccess('Quote rejected successfully.');
      setDecision(null);
    } catch (caught) {
      setDecisionError(messageForError(caught));
    } finally {
      decisionLock.current = false;
      if (mounted.current) setDecisionBusy(false);
    }
  };

  const closeRequest = async () => {
    if (!request || closeBusy || !window.confirm('Close this request? You may no longer receive new quotes for it.')) return;
    setCloseBusy(true);
    setError('');
    setSuccess('');
    try {
      await serviceRequestsApi.update(request.id, { status: 'closed' });
      const refreshed = await load(false);
      if (refreshed) setSuccess('Service request closed successfully.');
    } catch (caught) {
      setError(messageForError(caught));
    } finally {
      setCloseBusy(false);
    }
  };

  const requestReference = async () => {
    if (!request || referenceBusy) return;
    setReferenceBusy(true);
    setReferenceError('');
    try {
      await serviceRequestsApi.createReferenceRequest(request.id, referenceMessage.trim() || undefined);
      navigate('/customer/references?scope=sent');
    } catch (caught) {
      setReferenceError(messageForError(caught));
    } finally {
      setReferenceBusy(false);
    }
  };

  const contactProvider = async (quote: Quote) => {
    const scopeKey = request && user ? `${user.id}:${quote.providerId}:${request.id}` : null;
    if (!request || !user || contactingProviderId || contactLock.current === scopeKey) return;
    contactLock.current = scopeKey;
    const providerId = quote.providerId;
    const controller = new AbortController();
    contactController.current = controller;
    setContactingProviderId(providerId);
    setContactError(null);
    try {
      // Conversations are read only after an explicit click; shared reads dedupe this
      // lookup with an open Messages page without preloading every quote card.
      const conversations = await supportApi.listAll(controller.signal);
      if (controller.signal.aborted) return;
      const reusable = conversations.find((conversation) => conversation.customerId === user.id
        && conversation.providerId === providerId
        && conversation.serviceRequestId === request.id
        && conversation.bookingId == null);
      const { conversation } = reusable ? { conversation: reusable } : await supportApi.createConversation(providerId, request.id, controller.signal);
      if (controller.signal.aborted) return;
      navigate(`/customer/messages/${conversation.id}`);
    } catch (caught) {
      if (!controller.signal.aborted && mounted.current) setContactError({ providerId, message: messageForError(caught) });
    } finally {
      if (contactLock.current === scopeKey) contactLock.current = null;
      if (mounted.current && contactController.current === controller) setContactingProviderId(null);
    }
  };

  const openInformationConversation = async () => {
    if (!request?.providerId || !user || informationReplyBusy) return;
    const controller = new AbortController();
    informationController.current = controller;
    setInformationReplyBusy(true);
    setInformationReplyError('');
    try {
      const conversations = await supportApi.listAll(controller.signal, true);
      if (controller.signal.aborted) return;
      const conversation = conversations.find((item) => item.customerId === user.id
        && item.providerId === request.providerId
        && item.serviceRequestId === request.id
        && item.bookingId == null);
      if (!conversation) throw new Error('The message conversation for this request is not available yet.');
      navigate(`/customer/messages/${conversation.id}`);
    } catch (caught) {
      if (!controller.signal.aborted && mounted.current) setInformationReplyError(messageForError(caught));
    } finally {
      if (mounted.current && informationController.current === controller) setInformationReplyBusy(false);
    }
  };

  return <main className="request-page"><div className="request-shell request-shell--detail customer-request-detail">
    <Link className="back-link" to="/customer/requests">← Back to my requests</Link>
    {success ? <div className="success" role="status">{success}</div> : null}
    {status === 'loading' ? <section className="request-state" aria-live="polite">Loading request…</section> : null}
    {status === 'error' ? <section className="request-state request-state--error" role="alert"><h1>Request unavailable</h1><p>{error}</p><Link className="secondary-action" to="/customer/requests">Return to requests</Link></section> : null}
    {status === 'ready' && request ? <>
      <header className="request-detail-header"><div><p className="business-kicker">{categoryName ?? 'Service request'}</p><h1>{request.rawQuery}</h1><p>Submitted {new Date(request.createdAt).toLocaleString()}</p></div><div className="customer-request-header-actions"><div className="provider-request-statuses"><span className={`status-chip ${request.status}`}>{request.status}</span>{request.providerResponseStatus && request.providerResponseStatus !== 'pending' ? <span className={`status-chip ${request.providerResponseStatus === 'needs_information' ? 'needs-information' : request.providerResponseStatus}`}>{request.providerResponseStatus === 'needs_information' ? 'Information requested' : 'Declined'}</span> : null}</div>{canClose ? <button className="close-request-button" type="button" onClick={closeRequest} disabled={closeBusy}>{closeBusy ? 'Closing…' : 'Close Request'}</button> : null}</div></header>
      {error ? <p className="error" role="alert">{error}</p> : null}
      {request.providerResponseStatus === 'declined' ? <section className="request-detail-card request-detail-main" aria-label="Provider response"><h2>Request declined</h2><p>{request.providerResponseNote || 'This provider is unable to take this request at the moment.'}</p><p>This request and its attachments remain read-only.</p><Link className="primary-action" to="/customer/search">Create new request</Link></section> : null}
      {request.providerResponseStatus === 'needs_information' ? <section className="request-detail-card request-detail-main" aria-label="Provider response"><h2>Additional information requested</h2><p>The provider has sent a question about this request. Reply in the existing conversation.</p>{informationReplyError ? <p className="error" role="alert">{informationReplyError}</p> : null}<button className="primary-action" type="button" disabled={informationReplyBusy} onClick={() => void openInformationConversation()}>{informationReplyBusy ? 'Opening…' : informationReplyError ? 'Try again' : 'Reply in messages'}</button></section> : null}
      <section className="request-detail-card request-detail-main"><h2>Request details</h2><dl className="request-detail-facts"><div><dt>Service category</dt><dd>{categoryName ?? 'Not specified'}</dd></div><div><dt>Location</dt><dd>{locationName ?? 'Location unavailable'}</dd></div><div><dt>Requested start</dt><dd>{displayDateTime(request.preferredStartAt)}</dd></div><div><dt>Requested end</dt><dd>{displayDateTime(request.preferredEndAt)}</dd></div><div><dt>Budget</dt><dd>{displayBudget(request)}</dd></div><div><dt>Urgency</dt><dd className="capitalize">{request.urgency}</dd></div></dl><div className="request-description"><h3>Additional details</h3><p>{request.description || 'No additional details were provided.'}</p></div></section>

      {canRequestReference ? <section className="request-detail-card reference-request-panel" aria-labelledby="request-reference-heading">
        <div><p className="business-kicker">Customer reference</p><h2 id="request-reference-heading">Ask a previous customer</h2><p>Ask about their experience with this provider before making your decision.</p></div>
        <label htmlFor="reference-message">Question <span>(optional)</span></label>
        <textarea id="reference-message" maxLength={2000} value={referenceMessage} onChange={(event) => setReferenceMessage(event.target.value)} placeholder="For example: Did the final price match the quote?" />
        {referenceError ? <p className="error" role="alert">{referenceError}</p> : null}
        <div className="reference-request-actions"><Link className="secondary-action" to="/customer/references?scope=sent">View references</Link><button className="primary-action" type="button" disabled={referenceBusy} onClick={() => void requestReference()}>{referenceBusy ? 'Requesting…' : 'Request a reference'}</button></div>
      </section> : null}

      <section className="received-quotes-section" aria-labelledby="received-quotes-heading"><div className="received-quotes-heading"><div><p className="business-kicker">Provider responses</p><h2 id="received-quotes-heading">Received quotes</h2><p>Compare real provider quotes before making a decision.</p></div><strong>{quoteTotal} {quoteTotal === 1 ? 'quote' : 'quotes'}</strong></div>
        {quotes.length === 0 ? <div className="request-state quote-empty-state"><span className="request-state-icon" aria-hidden="true">Q</span><h3>No quotes received yet.</h3><p>Eligible providers can respond while this request accepts quotes.</p></div> : <div className="customer-quote-grid">
          {quotes.map((quote) => {
            const provider = providers.get(quote.providerId);
            if (!provider) return null;
            const expired = isPastExpiry(quote);
            const requestAllowsDecision = !['closed', 'cancelled', 'booked'].includes(request.status);
            const canDecide = quote.status === 'pending' && !expired && !acceptedQuote && requestAllowsDecision;
            return <article className={`customer-quote-card ${quote.status === 'accepted' ? 'customer-quote-card--accepted' : ''}`} key={quote.id}>
              <header><div><p>{provider.businessName}</p>{provider.verificationStatus === 'verified' ? <span>✓ Verified</span> : null}</div><span className={`status-chip ${quote.status}`}>{quote.status}</span></header>
              <strong className="customer-quote-price">{formatMinorCurrency(quote.amountMinor, quote.currency)}</strong>
              <dl><div><dt>Proposed start</dt><dd>{quote.proposedStartAt ? displayDateTime(quote.proposedStartAt) : 'No alternative proposed'}</dd></div><div><dt>Proposed end</dt><dd>{quote.proposedEndAt ? displayDateTime(quote.proposedEndAt) : 'No alternative proposed'}</dd></div><div><dt>Valid until</dt><dd>{displayDateTime(quote.expiresAt)}{expired && quote.status === 'pending' ? <span className="quote-expiry-warning">Past expiry</span> : null}</dd></div><div><dt>Description</dt><dd>{quote.message || 'No description provided.'}</dd></div></dl>
              <div className="customer-quote-actions"><Link className="secondary-action" to={`/providers/${quote.providerId}`}>View Provider</Link>{quote.status === 'accepted' ? <QuoteBookingLink quoteId={quote.id} request={request} /> : null}<button className="secondary-action" type="button" disabled={contactingProviderId === quote.providerId} onClick={() => void contactProvider(quote)}>{contactingProviderId === quote.providerId ? 'Opening…' : 'Message'}</button>{canDecide ? <><button className="quote-reject-button" type="button" onClick={() => { setDecision({ action: 'reject', quote }); setDecisionError(''); }}>Reject</button><button className="primary-action" type="button" onClick={() => { setDecision({ action: 'accept', quote }); setDecisionError(''); }}>Accept</button></> : null}</div>
              {contactError?.providerId === quote.providerId ? <p className="error" role="alert">{contactError.message} <button className="link-button" type="button" onClick={() => void contactProvider(quote)}>Try messaging again</button></p> : null}
              {quote.status === 'accepted' ? <div className="accepted-quote-next"><strong>Quote accepted</strong></div> : null}
            </article>;
          })}
        </div>}
      </section>
    </> : null}
    {decision ? <QuoteDecisionDialog action={decision.action} quote={decision.quote} provider={providers.get(decision.quote.providerId)!} busy={decisionBusy} error={decisionError} onCancel={() => { if (!decisionBusy) setDecision(null); }} onConfirm={confirmDecision} /> : null}
  </div></main>;
}
