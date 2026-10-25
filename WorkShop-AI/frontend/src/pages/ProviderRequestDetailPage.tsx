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
import { PricingDeclarationEditor } from '../components/quotes/PricingDeclarationEditor';
import type { LayoutOutletContext } from '../components/Layout';
import type { Category, Conversation, Location, Quote, ServiceRequest } from '../types/api';
import { formatMinorCurrency } from '../utils/currency';
import { TranslatableError, userMessageText, type UserMessage } from '../utils/errors';
import { formatLocationLabel } from '../utils/location';
import { categoryLabel } from '../utils/category';

const DECLINE_REASONS = ['unavailableTime', 'serviceArea', 'serviceScope', 'agreement', 'other'] as const;
type DeclineReason = typeof DECLINE_REASONS[number];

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
  const [responseAction, setResponseAction] = useState<'information' | 'decline' | null>(null);
  const [informationMessage, setInformationMessage] = useState('');
  const [declineReason, setDeclineReason] = useState<DeclineReason | ''>('');
  const [declineNote, setDeclineNote] = useState('');
  const [responseBusy, setResponseBusy] = useState(false);
  const [responseError, setResponseError] = useState<UserMessage | null>(null);
  const [createdConversation, setCreatedConversation] = useState<Conversation | null>(null);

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

  const quoteSubmitted = (created: Quote) => {
    setQuote(created);
    setRequest((current) => current ? { ...current, providerResponseStatus: 'pending' } : current);
    setSuccess({ key: 'requests.providerDetail.quoteSubmitted' });
  };
  const withdraw = async () => {
    if (!quote || withdrawBusy || !window.confirm(t('requests.providerDetail.confirmWithdraw'))) return;
    setWithdrawBusy(true); setError(null); setSuccess(null);
    try {
      const response = await serviceRequestsApi.withdrawQuote(quote.id);
      setQuote(response.quote);
      setSuccess({ key: 'requests.providerDetail.quoteWithdrawn' });
    } catch (caught) { setError({ error: caught }); } finally { setWithdrawBusy(false); }
  };

  const requestInformation = async () => {
    const message = informationMessage.trim();
    if (!request || !message || responseBusy) return;
    setResponseBusy(true);
    setResponseError(null);
    try {
      const result = await serviceRequestsApi.requestInformation(request.id, message);
      setRequest(result.serviceRequest);
      setCreatedConversation(result.conversation);
      setInformationMessage('');
      setResponseAction(null);
    } catch (caught) {
      setResponseError({ error: caught });
    } finally {
      setResponseBusy(false);
    }
  };

  const declineRequest = async () => {
    if (!request || responseBusy) return;
    setResponseBusy(true);
    setResponseError(null);
    try {
      const note = declineReason === 'other'
        ? declineNote.trim()
        : declineReason ? t(`requests.providerDetail.declineReasons.${declineReason}`) : '';
      const result = await serviceRequestsApi.updateProviderResponse(request.id, {
        status: 'declined',
        ...(note ? { note } : {}),
      });
      setRequest(result.serviceRequest);
      setDeclineReason('');
      setDeclineNote('');
      setResponseAction(null);
    } catch (caught) {
      setResponseError({ error: caught });
    } finally {
      setResponseBusy(false);
    }
  };

  return <main className="request-page"><div className="request-shell request-shell--detail">
    <Link className="back-link" to="/provider/requests">{t('requests.providerDetail.back')}</Link>
    {success ? <div className="success" role="status">{userMessageText(success)}</div> : null}
    {status === 'loading' ? <section className="request-state" aria-live="polite">{t('requests.providerDetail.loading')}</section> : null}
    {status === 'error' ? <section className="request-state request-state--error" role="alert"><h1>{t('requests.shared.requestUnavailable')}</h1><p>{error && userMessageText(error)}</p><Link className="secondary-action" to="/provider/requests">{t('requests.shared.returnToRequests')}</Link></section> : null}
    {status === 'ready' && request ? <>
      <header className="request-detail-header"><div><p className="business-kicker">{t('requests.providerDetail.kicker')}</p><h1>{request.rawQuery}</h1><p>{t('requests.shared.created', { date: new Date(request.createdAt).toLocaleString(formatLocale()) })}</p></div><div className="provider-request-statuses"><span className={`status-chip ${request.status}`}>{t(`requests.requestStatus.${request.status}`)}</span>{request.providerResponseStatus && request.providerResponseStatus !== 'pending' ? <span className={`status-chip ${request.providerResponseStatus === 'needs_information' ? 'needs-information' : request.providerResponseStatus}`}>{t(`requests.providerResponseStatus.${request.providerResponseStatus}`)}</span> : null}</div></header>
      <div className="provider-request-detail-layout"><section className="request-detail-card"><h2>{t('requests.shared.requestDetails')}</h2><dl className="request-detail-facts"><div><dt>{t('requests.shared.serviceCategory')}</dt><dd>{categoryName ?? t('requests.shared.notSpecified')}</dd></div><div><dt>{t('requests.shared.location')}</dt><dd>{locationName ?? t('requests.shared.locationUnavailable')}</dd></div><div><dt>{t('requests.shared.budget')}</dt><dd>{budgetLabel(request)}</dd></div><div><dt>{t('requests.shared.urgency')}</dt><dd className="capitalize">{t(`requests.urgency.${request.urgency}`)}</dd></div><div><dt>{t('requests.providerDetail.preferredStart')}</dt><dd>{dateTimeLabel(request.preferredStartAt)}</dd></div><div><dt>{t('requests.providerDetail.preferredEnd')}</dt><dd>{dateTimeLabel(request.preferredEndAt)}</dd></div></dl><div className="request-description"><h3>{t('requests.shared.description')}</h3><p>{request.description || t('requests.providerDetail.noDescription')}</p></div>
        {request.providerResponseStatus === 'needs_information' ? <div className="provider-response-summary"><h3>{t('requests.providerDetail.informationSummaryTitle')}</h3><p>{t('requests.providerDetail.informationSummaryBody')}</p></div> : null}
        {request.providerResponseStatus === 'declined' ? <div className="provider-response-summary"><h3>{t('requests.providerDetail.declinedSummaryTitle')}</h3><p>{request.providerResponseNote || t('requests.providerDetail.declinedSummaryDefault')}</p></div> : null}
        {request.status === 'open' && request.providerResponseStatus !== 'declined' && !quote ? <div className="provider-response-actions">
          {responseAction === null ? <>{request.providerResponseStatus !== 'needs_information' ? <button className="secondary-action" type="button" onClick={() => { setResponseAction('information'); setResponseError(null); }}>{t('requests.providerDetail.requestInformation')}</button> : null}<button className="danger-action" type="button" onClick={() => { setResponseAction('decline'); setResponseError(null); }}>{t('requests.providerDetail.declineRequest')}</button></> : null}
          {responseAction === 'information' ? <div className="provider-response-form"><label htmlFor="information-request-message">{t('requests.providerDetail.informationQuestion')}</label><textarea id="information-request-message" maxLength={5000} value={informationMessage} onChange={(event) => setInformationMessage(event.target.value)} autoFocus />{responseError ? <p className="error" role="alert">{userMessageText(responseError)}</p> : null}<div className="quote-form-actions"><button className="secondary-action" type="button" disabled={responseBusy} onClick={() => { setResponseAction(null); setResponseError(null); }}>{t('requests.providerDetail.cancel')}</button><button className="primary-action" type="button" disabled={responseBusy || !informationMessage.trim()} onClick={() => void requestInformation()}>{responseBusy ? t('requests.providerDetail.sending') : t('requests.providerDetail.sendRequest')}</button></div></div> : null}
          {responseAction === 'decline' ? <div className="provider-response-form"><p>{t('requests.providerDetail.declineWarning')}</p><fieldset className="decline-reason-options"><legend>{t('requests.providerDetail.reason')} <span>({t('requests.providerDetail.optional')})</span></legend>{DECLINE_REASONS.map((reason) => <label className={`decline-reason-option ${declineReason === reason ? 'is-selected' : ''}`} key={reason}><input type="radio" name="decline-reason" value={reason} checked={declineReason === reason} onChange={() => setDeclineReason(reason)} /><span>{t(`requests.providerDetail.declineReasons.${reason}`)}</span></label>)}</fieldset>{declineReason === 'other' ? <textarea className="decline-other-note" aria-label={t('requests.providerDetail.declineReasons.other')} maxLength={1000} value={declineNote} onChange={(event) => setDeclineNote(event.target.value)} placeholder={t('requests.providerDetail.otherReasonPlaceholder')} autoFocus /> : null}{responseError ? <p className="error" role="alert">{userMessageText(responseError)}</p> : null}<div className="quote-form-actions"><button className="secondary-action" type="button" disabled={responseBusy} onClick={() => { setResponseAction(null); setResponseError(null); }}>{t('requests.providerDetail.cancel')}</button><button className="danger-action" type="button" disabled={responseBusy} onClick={() => void declineRequest()}>{responseBusy ? t('requests.providerDetail.declining') : t('requests.providerDetail.declineRequest')}</button></div></div> : null}
        </div> : null}
        <RequestConversations requestId={id} asProvider createdConversation={createdConversation} /></section>

        <aside className="provider-quote-column">
          {quote ? <section className="request-detail-card provider-own-quote"><div className="card-heading"><div><p className="business-kicker">{t('requests.providerDetail.yourQuote')}</p><h2>{t('requests.providerDetail.quoteDetails')}</h2></div><span className={`status-chip ${quote.status}`}>{t(`requests.quoteStatus.${quote.status}`)}</span></div><strong className="provider-quote-price">{formatMinorCurrency(quote.amountMinor, quote.currency)}</strong><dl><div><dt>{t('requests.shared.description')}</dt><dd>{quote.message || t('requests.shared.noDescription')}</dd></div><div><dt>{t('requests.providerDetail.expires')}</dt><dd>{dateTimeLabel(quote.expiresAt)}</dd></div><div><dt>{t('requests.shared.proposedStart')}</dt><dd>{dateTimeLabel(quote.proposedStartAt)}</dd></div><div><dt>{t('requests.shared.proposedEnd')}</dt><dd>{dateTimeLabel(quote.proposedEndAt)}</dd></div></dl>{quote.status === 'pending' ? <button className="withdraw-quote-button" type="button" onClick={withdraw} disabled={withdrawBusy}>{withdrawBusy ? t('requests.providerDetail.withdrawing') : t('requests.providerDetail.withdrawQuote')}</button> : null}{error ? <p className="error" role="alert">{userMessageText(error)}</p> : null}</section> : ['open', 'matched', 'quoted'].includes(request.status) ? <section className="request-detail-card"><ProviderQuoteForm request={request} onSubmitted={quoteSubmitted} /></section> : <section className="request-detail-card"><p className="business-kicker">{t('requests.providerDetail.quotesClosed')}</p><h2>{t('requests.providerDetail.quotesClosedBody')}</h2></section>}
        </aside>
        {quote?.status==='pending'&&<PricingDeclarationEditor kind="quote" id={quote.id}/>}
      </div>
    </> : null}
  </div></main>;
}
