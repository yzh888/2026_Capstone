import { QuoteBookingLink } from '../components/bookings/QuoteBookingLink';
import { useAuth } from '../auth/AuthContext';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import i18n, { formatLocale } from '../i18n';
import { categoriesApi } from '../api/categories';
import { locationsApi } from '../api/locations';
import { providerApi } from '../api/provider';
import { serviceRequestsApi } from '../api/serviceRequests';
import { supportApi } from '../api/support';
import { QuoteDecisionDialog } from '../components/quotes/QuoteDecisionDialog';
import type { Category, Location, ProviderProfile, Quote, ServiceRequest } from '../types/api';
import { formatMinorCurrency } from '../utils/currency';
import { TranslatableError, userMessageText, type UserMessage } from '../utils/errors';
import { formatLocationLabel } from '../utils/location';
import { categoryLabel } from '../utils/category';
import { declineNoteText } from '../utils/declineReason';
import { usePricingCapability } from '../hooks/usePricingCapability';

interface RouteState { successMessage?: UserMessage | string }
interface Decision { action: 'accept' | 'reject'; quote: Quote }

function displayDateTime(value: string | null) {
  if (!value) return i18n.t('requests.shared.notSpecified');
  return new Date(value).toLocaleString(formatLocale(), { dateStyle: 'long', timeStyle: 'short' });
}

function displayBudget(request: ServiceRequest) {
  const min = request.budgetMinMinor == null ? null : formatMinorCurrency(request.budgetMinMinor, request.currency);
  const max = request.budgetMaxMinor == null ? null : formatMinorCurrency(request.budgetMaxMinor, request.currency);
  if (min && max) return `${min} – ${max}`;
  if (min) return i18n.t('requests.shared.budgetFrom', { amount: min });
  if (max) return i18n.t('requests.shared.budgetUpTo', { amount: max });
  return i18n.t('requests.shared.notSpecified');
}

function successText(message: UserMessage | string) {
  return typeof message === 'string' ? message : userMessageText(message);
}

function isPastExpiry(quote: Quote) {
  return Boolean(quote.expiresAt && new Date(quote.expiresAt) <= new Date());
}

export function CustomerRequestDetailPage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const { t } = useTranslation();
  const pricingCapability=usePricingCapability();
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
  const [error, setError] = useState<UserMessage | null>(null);
  const [success, setSuccess] = useState<UserMessage | string | null>(routeSuccess ?? null);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [decisionBusy, setDecisionBusy] = useState(false);
  const [decisionError, setDecisionError] = useState<UserMessage | null>(null);
  const [closeBusy, setCloseBusy] = useState(false);
  const [referenceMessage, setReferenceMessage] = useState('');
  const [referenceBusy, setReferenceBusy] = useState(false);
  const [referenceError, setReferenceError] = useState<UserMessage | null>(null);
  const [contactingProviderId, setContactingProviderId] = useState<string | null>(null);
  const [contactError, setContactError] = useState<{ providerId: string; message: UserMessage } | null>(null);
  const [informationReplyBusy, setInformationReplyBusy] = useState(false);
  const [informationReplyError, setInformationReplyError] = useState<UserMessage | null>(null);

  const load = useCallback(async (showLoading = true) => {
    if (showLoading) setStatus('loading');
    setError(null);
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
      if (requestResponse.serviceRequest.customerId !== user?.id) throw new TranslatableError('requests.customerDetail.notInWorkspace');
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
      setError({ error: caught });
      if (showLoading) setStatus('error');
      return false;
    }
  }, [id, user?.id]);

  useEffect(() => { void load(); }, [load]);

  const category = useMemo(() => categories.find((item) => item.id === request?.categoryId), [categories, request]);
  const categoryName = category ? categoryLabel(category.name, category.slug) : undefined;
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
    setDecisionError(null);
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
        setDecisionError({ key: 'requests.customerDetail.decisionSavedReloadFailed' });
        return;
      }
      setSuccess({ key: 'requests.customerDetail.quoteRejected' });
      setDecision(null);
    } catch (caught) {
      setDecisionError({ error: caught });
    } finally {
      decisionLock.current = false;
      if (mounted.current) setDecisionBusy(false);
    }
  };

  const closeRequest = async () => {
    if (!request || closeBusy || !window.confirm(t('requests.customerDetail.confirmClose'))) return;
    setCloseBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await serviceRequestsApi.update(request.id, { status: 'closed' });
      const refreshed = await load(false);
      if (refreshed) setSuccess({ key: 'requests.customerDetail.requestClosed' });
    } catch (caught) {
      setError({ error: caught });
    } finally {
      setCloseBusy(false);
    }
  };

  const requestReference = async () => {
    if (!request || referenceBusy) return;
    setReferenceBusy(true);
    setReferenceError(null);
    try {
      await serviceRequestsApi.createReferenceRequest(request.id, referenceMessage.trim() || undefined);
      navigate('/customer/references?scope=sent');
    } catch (caught) {
      setReferenceError({ error: caught });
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
      if (!controller.signal.aborted && mounted.current) setContactError({ providerId, message: { error: caught } });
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
    setInformationReplyError(null);
    try {
      const conversations = await supportApi.listAll(controller.signal, true);
      if (controller.signal.aborted) return;
      const conversation = conversations.find((item) => item.customerId === user.id
        && item.providerId === request.providerId
        && item.serviceRequestId === request.id
        && item.bookingId == null);
      if (!conversation) throw new TranslatableError('requests.customerDetail.conversationUnavailable');
      navigate(`/customer/messages/${conversation.id}`);
    } catch (caught) {
      if (!controller.signal.aborted && mounted.current) setInformationReplyError({ error: caught });
    } finally {
      if (mounted.current && informationController.current === controller) setInformationReplyBusy(false);
    }
  };

  return <main className="request-page"><div className="request-shell request-shell--detail customer-request-detail">
    <Link className="back-link" to="/customer/requests">{t('requests.customerDetail.back')}</Link>
    {success ? <div className="success" role="status">{successText(success)}</div> : null}
    {status === 'loading' ? <section className="request-state" aria-live="polite">{t('requests.customerDetail.loading')}</section> : null}
    {status === 'error' ? <section className="request-state request-state--error" role="alert"><h1>{t('requests.shared.requestUnavailable')}</h1><p>{error && userMessageText(error)}</p><Link className="secondary-action" to="/customer/requests">{t('requests.shared.returnToRequests')}</Link></section> : null}
    {status === 'ready' && request ? <>
      <header className="request-detail-header"><div><p className="business-kicker">{categoryName ?? t('requests.shared.serviceRequest')}</p><h1>{request.rawQuery}</h1><p>{t('requests.customerDetail.submitted', { date: new Date(request.createdAt).toLocaleString(formatLocale()) })}</p></div><div className="customer-request-header-actions"><div className="provider-request-statuses"><span className={`status-chip ${request.status}`}>{t(`requests.requestStatus.${request.status}`)}</span>{request.providerResponseStatus && request.providerResponseStatus !== 'pending' ? <span className={`status-chip ${request.providerResponseStatus === 'needs_information' ? 'needs-information' : request.providerResponseStatus}`}>{t(`requests.providerResponseStatus.${request.providerResponseStatus}`)}</span> : null}</div>{canClose ? <button className="close-request-button" type="button" onClick={closeRequest} disabled={closeBusy}>{closeBusy ? t('requests.customerDetail.closing') : t('requests.customerDetail.closeRequest')}</button> : null}</div></header>
      {error ? <p className="error" role="alert">{userMessageText(error)}</p> : null}
      {request.providerResponseStatus === 'declined' ? <section className="request-detail-card request-detail-main" aria-label={t('requests.customerDetail.providerResponse')}><h2>{t('requests.customerDetail.declinedTitle')}</h2><p>{declineNoteText(request) || t('requests.customerDetail.declinedDefault')}</p><p>{t('requests.customerDetail.readOnly')}</p><Link className="primary-action" to="/customer/search">{t('requests.customerDetail.createNewRequest')}</Link></section> : null}
      {request.providerResponseStatus === 'needs_information' ? <section className="request-detail-card request-detail-main" aria-label={t('requests.customerDetail.providerResponse')}><h2>{t('requests.customerDetail.informationRequestedTitle')}</h2><p>{t('requests.customerDetail.informationRequestedBody')}</p>{informationReplyError ? <p className="error" role="alert">{userMessageText(informationReplyError)}</p> : null}<button className="primary-action" type="button" disabled={informationReplyBusy} onClick={() => void openInformationConversation()}>{informationReplyBusy ? t('requests.customerDetail.opening') : informationReplyError ? t('requests.shared.tryAgain') : t('requests.customerDetail.replyInMessages')}</button></section> : null}
      <section className="request-detail-card request-detail-main"><h2>{t('requests.shared.requestDetails')}</h2><dl className="request-detail-facts"><div><dt>{t('requests.shared.serviceCategory')}</dt><dd>{categoryName ?? t('requests.shared.notSpecified')}</dd></div><div><dt>{t('requests.shared.location')}</dt><dd>{locationName ?? t('requests.shared.locationUnavailable')}</dd></div><div><dt>{t('requests.customerDetail.requestedStart')}</dt><dd>{displayDateTime(request.preferredStartAt)}</dd></div><div><dt>{t('requests.customerDetail.requestedEnd')}</dt><dd>{displayDateTime(request.preferredEndAt)}</dd></div><div><dt>{t('requests.shared.budget')}</dt><dd>{displayBudget(request)}</dd></div><div><dt>{t('requests.shared.urgency')}</dt><dd className="capitalize">{t(`requests.urgency.${request.urgency}`)}</dd></div></dl><div className="request-description"><h3>{t('requests.customerDetail.additionalDetails')}</h3><p>{request.description || t('requests.customerDetail.noAdditionalDetails')}</p></div></section>

      {canRequestReference ? <section className="request-detail-card reference-request-panel" aria-labelledby="request-reference-heading">
        <div><p className="business-kicker">{t('requests.customerDetail.referenceKicker')}</p><h2 id="request-reference-heading">{t('requests.customerDetail.referenceTitle')}</h2><p>{t('requests.customerDetail.referenceBody')}</p></div>
        <label htmlFor="reference-message">{t('requests.customerDetail.referenceQuestion')} <span>{t('requests.customerDetail.optional')}</span></label>
        <textarea id="reference-message" maxLength={2000} value={referenceMessage} onChange={(event) => setReferenceMessage(event.target.value)} placeholder={t('requests.customerDetail.referencePlaceholder')} />
        {referenceError ? <p className="error" role="alert">{userMessageText(referenceError)}</p> : null}
        <div className="reference-request-actions"><Link className="secondary-action" to="/customer/references?scope=sent">{t('requests.customerDetail.viewReferences')}</Link><button className="primary-action" type="button" disabled={referenceBusy} onClick={() => void requestReference()}>{referenceBusy ? t('requests.customerDetail.requesting') : t('requests.customerDetail.requestReference')}</button></div>
      </section> : null}

      <section className="received-quotes-section" aria-labelledby="received-quotes-heading"><div className="received-quotes-heading"><div><p className="business-kicker">{t('requests.customerDetail.responsesKicker')}</p><h2 id="received-quotes-heading">{t('requests.customerDetail.receivedQuotes')}</h2><p>{t('requests.customerDetail.receivedQuotesBody')}</p></div><strong>{t('requests.customerDetail.quoteCount', { count: quoteTotal })}</strong></div>
        {quotes.length === 0 ? <div className="request-state quote-empty-state"><span className="request-state-icon" aria-hidden="true">Q</span><h3>{t('requests.customerDetail.noQuotesTitle')}</h3><p>{t('requests.customerDetail.noQuotesBody')}</p></div> : <div className="customer-quote-grid">
          {quotes.map((quote) => {
            const provider = providers.get(quote.providerId);
            if (!provider) return null;
            const expired = isPastExpiry(quote);
            const requestAllowsDecision = !['closed', 'cancelled', 'booked'].includes(request.status);
            const canDecide = quote.status === 'pending' && !expired && !acceptedQuote && requestAllowsDecision;
            return <article className={`customer-quote-card ${quote.status === 'accepted' ? 'customer-quote-card--accepted' : ''}`} key={quote.id}>
              <header><div><p>{provider.businessName}</p>{provider.verificationStatus === 'verified' ? <span>{t('requests.customerDetail.verified')}</span> : null}</div><span className={`status-chip ${quote.status}`}>{t(`requests.quoteStatus.${quote.status}`)}</span></header>
              <strong className="customer-quote-price">{formatMinorCurrency(quote.amountMinor, quote.currency)}</strong>
              <dl><div><dt>{t('requests.shared.proposedStart')}</dt><dd>{quote.proposedStartAt ? displayDateTime(quote.proposedStartAt) : t('requests.customerDetail.noAlternative')}</dd></div><div><dt>{t('requests.shared.proposedEnd')}</dt><dd>{quote.proposedEndAt ? displayDateTime(quote.proposedEndAt) : t('requests.customerDetail.noAlternative')}</dd></div><div><dt>{t('requests.customerDetail.validUntil')}</dt><dd>{displayDateTime(quote.expiresAt)}{expired && quote.status === 'pending' ? <span className="quote-expiry-warning">{t('requests.customerDetail.pastExpiry')}</span> : null}</dd></div><div><dt>{t('requests.shared.description')}</dt><dd>{quote.message || t('requests.shared.noDescription')}</dd></div></dl>
              <div className="customer-quote-actions"><Link className="secondary-action" to={`/providers/${quote.providerId}`}>{t('requests.customerDetail.viewProvider')}</Link>{quote.status === 'accepted' ? <QuoteBookingLink quoteId={quote.id} request={request} /> : null}<button className="secondary-action" type="button" disabled={contactingProviderId === quote.providerId} onClick={() => void contactProvider(quote)}>{contactingProviderId === quote.providerId ? t('requests.customerDetail.opening') : t('requests.customerDetail.message')}</button>{canDecide ? <><button className="quote-reject-button" type="button" onClick={() => { setDecision({ action: 'reject', quote }); setDecisionError(null); }}>{t('requests.customerDetail.reject')}</button><button className="primary-action" type="button" onClick={() => { setDecision({ action: 'accept', quote }); setDecisionError(null); }}>{t('requests.customerDetail.accept')}</button></> : null}</div>
              {pricingCapability?.enabled&&canDecide&&<Link to="/customer/assistant" state={{
                assistantDraft:'Is the quote I received higher than comparable local listings?',
                pricingSelection:{quote_id:quote.id},
                pricingContext:{category_id:request.categoryId,location:{location_id:request.locationId,precision:'area_centre'}},
              }}>Compare with provider-listed prices</Link>}
              {contactError?.providerId === quote.providerId ? <p className="error" role="alert">{userMessageText(contactError.message)} <button className="link-button" type="button" onClick={() => void contactProvider(quote)}>{t('requests.customerDetail.tryMessagingAgain')}</button></p> : null}
              {quote.status === 'accepted' ? <div className="accepted-quote-next"><strong>{t('requests.customerDetail.quoteAccepted')}</strong></div> : null}
            </article>;
          })}
        </div>}
      </section>
    </> : null}
    {decision ? <QuoteDecisionDialog action={decision.action} quote={decision.quote} provider={providers.get(decision.quote.providerId)!} busy={decisionBusy} error={decisionError} onCancel={() => { if (!decisionBusy) setDecision(null); }} onConfirm={confirmDecision} /> : null}
  </div></main>;
}
