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
import type { Category, Conversation, Location, Quote, ServiceRequest } from '../types/api';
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

const DECLINE_REASONS = [
  'Unavailable at requested time',
  'Outside my service area',
  'Outside my service scope',
  'Unable to reach an agreement',
  'Other',
] as const;
type DeclineReason = typeof DECLINE_REASONS[number];

export function ProviderRequestDetailPage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const outletContext = useOutletContext<LayoutOutletContext | undefined>();
  const setHasUnreadProviderRequests = outletContext?.setHasUnreadProviderRequests;
  const setHasUnreadProviderBookings = outletContext?.setHasUnreadProviderBookings;
  const [request, setRequest] = useState<ServiceRequest | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [withdrawBusy, setWithdrawBusy] = useState(false);
  const [responseAction, setResponseAction] = useState<'information' | 'decline' | null>(null);
  const [informationMessage, setInformationMessage] = useState('');
  const [declineReason, setDeclineReason] = useState<DeclineReason | ''>('');
  const [declineNote, setDeclineNote] = useState('');
  const [responseBusy, setResponseBusy] = useState(false);
  const [responseError, setResponseError] = useState('');
  const [createdConversation, setCreatedConversation] = useState<Conversation | null>(null);

  const load = useCallback(async () => {
    setStatus('loading');
    setError('');
    try {
      const [requestResponse, quoteResponse, categoryResponse, locationResponse] = await Promise.all([
        serviceRequestsApi.get(id), serviceRequestsApi.listQuotes(id, 1, 1), categoriesApi.list(), locationsApi.list(),
      ]);
      if (requestResponse.serviceRequest.customerId === user?.id) {
        throw new Error('This request is not available in the provider workspace.');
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

  const quoteSubmitted = (created: Quote) => {
    setQuote(created);
    setRequest((current) => current ? { ...current, providerResponseStatus: 'pending' } : current);
    setSuccess('Quote submitted successfully.');
  };
  const withdraw = async () => {
    if (!quote || withdrawBusy || !window.confirm('Withdraw this quote? This action cannot be undone.')) return;
    setWithdrawBusy(true); setError(''); setSuccess('');
    try {
      const response = await serviceRequestsApi.withdrawQuote(quote.id);
      setQuote(response.quote);
      setSuccess('Quote withdrawn successfully.');
    } catch (caught) { setError(messageForError(caught)); } finally { setWithdrawBusy(false); }
  };

  const requestInformation = async () => {
    const message = informationMessage.trim();
    if (!request || !message || responseBusy) return;
    setResponseBusy(true);
    setResponseError('');
    try {
      const result = await serviceRequestsApi.requestInformation(request.id, message);
      setRequest(result.serviceRequest);
      setCreatedConversation(result.conversation);
      setInformationMessage('');
      setResponseAction(null);
    } catch (caught) {
      setResponseError(messageForError(caught));
    } finally {
      setResponseBusy(false);
    }
  };

  const declineRequest = async () => {
    if (!request || responseBusy) return;
    setResponseBusy(true);
    setResponseError('');
    try {
      const note = declineReason === 'Other' ? declineNote.trim() : declineReason;
      const result = await serviceRequestsApi.updateProviderResponse(request.id, {
        status: 'declined',
        ...(note ? { note } : {}),
      });
      setRequest(result.serviceRequest);
      setDeclineReason('');
      setDeclineNote('');
      setResponseAction(null);
    } catch (caught) {
      setResponseError(messageForError(caught));
    } finally {
      setResponseBusy(false);
    }
  };

  return <main className="request-page"><div className="request-shell request-shell--detail">
    <Link className="back-link" to="/provider/requests">← Back to available requests</Link>
    {success ? <div className="success" role="status">{success}</div> : null}
    {status === 'loading' ? <section className="request-state" aria-live="polite">Loading public request…</section> : null}
    {status === 'error' ? <section className="request-state request-state--error" role="alert"><h1>Request unavailable</h1><p>{error}</p><Link className="secondary-action" to="/provider/requests">Return to requests</Link></section> : null}
    {status === 'ready' && request ? <>
      <header className="request-detail-header"><div><p className="business-kicker">Public service request</p><h1>{request.rawQuery}</h1><p>Created {new Date(request.createdAt).toLocaleString()}</p></div><div className="provider-request-statuses"><span className={`status-chip ${request.status}`}>{request.status}</span>{request.providerResponseStatus && request.providerResponseStatus !== 'pending' ? <span className={`status-chip ${request.providerResponseStatus === 'needs_information' ? 'needs-information' : request.providerResponseStatus}`}>{request.providerResponseStatus === 'needs_information' ? 'Information requested' : 'Declined'}</span> : null}</div></header>
      <div className="provider-request-detail-layout"><section className="request-detail-card"><h2>Request details</h2><dl className="request-detail-facts"><div><dt>Service category</dt><dd>{categoryName ?? 'Not specified'}</dd></div><div><dt>Location</dt><dd>{locationName ?? 'Location unavailable'}</dd></div><div><dt>Budget</dt><dd>{budgetLabel(request)}</dd></div><div><dt>Urgency</dt><dd className="capitalize">{request.urgency}</dd></div><div><dt>Preferred start</dt><dd>{dateTimeLabel(request.preferredStartAt)}</dd></div><div><dt>Preferred end</dt><dd>{dateTimeLabel(request.preferredEndAt)}</dd></div></dl><div className="request-description"><h3>Description</h3><p>{request.description || 'No additional description was provided.'}</p></div>
        {request.providerResponseStatus === 'needs_information' ? <div className="provider-response-summary"><h3>Information requested</h3><p>Your question was sent in Messages. You can still submit a quote when you have enough detail.</p></div> : null}
        {request.providerResponseStatus === 'declined' ? <div className="provider-response-summary"><h3>Request declined</h3><p>{request.providerResponseNote || 'You declined this request.'}</p></div> : null}
        {request.status === 'open' && request.providerResponseStatus !== 'declined' && !quote ? <div className="provider-response-actions">
          {responseAction === null ? <>{request.providerResponseStatus !== 'needs_information' ? <button className="secondary-action" type="button" onClick={() => { setResponseAction('information'); setResponseError(''); }}>Request information</button> : null}<button className="danger-action" type="button" onClick={() => { setResponseAction('decline'); setResponseError(''); }}>Decline request</button></> : null}
          {responseAction === 'information' ? <div className="provider-response-form"><label htmlFor="information-request-message">What information do you need?</label><textarea id="information-request-message" maxLength={5000} value={informationMessage} onChange={(event) => setInformationMessage(event.target.value)} autoFocus />{responseError ? <p className="error" role="alert">{responseError}</p> : null}<div className="quote-form-actions"><button className="secondary-action" type="button" disabled={responseBusy} onClick={() => { setResponseAction(null); setResponseError(''); }}>Cancel</button><button className="primary-action" type="button" disabled={responseBusy || !informationMessage.trim()} onClick={() => void requestInformation()}>{responseBusy ? 'Sending…' : 'Send request'}</button></div></div> : null}
          {responseAction === 'decline' ? <div className="provider-response-form"><p>Declining closes this request and cannot be withdrawn.</p><fieldset className="decline-reason-options"><legend>Reason <span>(optional)</span></legend>{DECLINE_REASONS.map((reason) => <label className={`decline-reason-option ${declineReason === reason ? 'is-selected' : ''}`} key={reason}><input type="radio" name="decline-reason" value={reason} checked={declineReason === reason} onChange={() => setDeclineReason(reason)} /><span>{reason}</span></label>)}</fieldset>{declineReason === 'Other' ? <textarea className="decline-other-note" aria-label="Other decline reason" maxLength={1000} value={declineNote} onChange={(event) => setDeclineNote(event.target.value)} placeholder="Briefly explain your reason (optional)" autoFocus /> : null}{responseError ? <p className="error" role="alert">{responseError}</p> : null}<div className="quote-form-actions"><button className="secondary-action" type="button" disabled={responseBusy} onClick={() => { setResponseAction(null); setResponseError(''); }}>Cancel</button><button className="danger-action" type="button" disabled={responseBusy} onClick={() => void declineRequest()}>{responseBusy ? 'Declining…' : 'Decline request'}</button></div></div> : null}
        </div> : null}
        <RequestConversations requestId={id} asProvider createdConversation={createdConversation} /></section>

        <aside className="provider-quote-column">
          {quote ? <section className="request-detail-card provider-own-quote"><div className="card-heading"><div><p className="business-kicker">Your quote</p><h2>Quote details</h2></div><span className={`status-chip ${quote.status}`}>{quote.status}</span></div><strong className="provider-quote-price">{formatMinorCurrency(quote.amountMinor, quote.currency)}</strong><dl><div><dt>Description</dt><dd>{quote.message || 'No description provided.'}</dd></div><div><dt>Expires</dt><dd>{dateTimeLabel(quote.expiresAt)}</dd></div><div><dt>Proposed start</dt><dd>{dateTimeLabel(quote.proposedStartAt)}</dd></div><div><dt>Proposed end</dt><dd>{dateTimeLabel(quote.proposedEndAt)}</dd></div></dl>{quote.status === 'pending' ? <button className="withdraw-quote-button" type="button" onClick={withdraw} disabled={withdrawBusy}>{withdrawBusy ? 'Withdrawing…' : 'Withdraw Quote'}</button> : null}{error ? <p className="error" role="alert">{error}</p> : null}</section> : ['open', 'matched', 'quoted'].includes(request.status) ? <section className="request-detail-card"><ProviderQuoteForm request={request} onSubmitted={quoteSubmitted} /></section> : <section className="request-detail-card"><p className="business-kicker">Quotes closed</p><h2>This request no longer accepts quotes</h2></section>}
        </aside>
      </div>
    </> : null}
  </div></main>;
}
