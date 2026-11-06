import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useNavigationType, useParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useAiConversation } from '../hooks/useAiConversation';
import { conversationActivity, conversationTitles, recentConversations, rememberConversation, rememberConversationTitle } from '../storage/aiRecent';
import { Modal } from '../components/Modal';
import { AssistantWorkspace as AssistantConversationWorkspace } from '../components/assistant-page/AssistantWorkspace';
import { ServiceDetailModal } from '../components/search/ServiceDetailModal';
import { categoriesApi } from '../api/categories';
import { providerApi } from '../api/provider';
import { ApiError } from '../api/client';
import { aiV3Api } from '../api/aiV3';
import type { AiRecommendation, AiContext, PricingSelection, PublicResponse } from '../types/aiV3';
import { usePricingCapability } from '../hooks/usePricingCapability';
import type { SearchLocation } from '../types/api';
import type { ServicePresentation } from '../types/servicePresentation';
import { useTranslation } from 'react-i18next';
import { useLocations } from '../hooks/useLocations';
import '../search.css';
import '../assistant.css';

const assistantDraftKeys = ['assistantDraft', 'assistantLocation', 'pricingSelection', 'pricingContext'] as const;

function withoutAssistantDrafts(state: unknown) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return null;
  const remaining = { ...state } as Record<string, unknown>;
  assistantDraftKeys.forEach(key => { delete remaining[key]; });
  return Object.keys(remaining).length ? remaining : null;
}

function AssistantDetails({service,onClose}:{service:ServicePresentation;onClose:()=>void}) {
  const {locations,status}=useLocations();
  return <ServiceDetailModal service={service} locations={locations} locationsStatus={status} onClose={onClose}/>;
}

function AssistantWorkspace({ owner }: { owner: string }) {
  const { t } = useTranslation();
  const { conversationId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { state } = location;
  const navigationType = useNavigationType();
  const restoredCanonical = Boolean(conversationId && navigationType === 'POP'
    && performance.getEntriesByType?.('navigation').some(entry => ['reload', 'back_forward'].includes((entry as PerformanceNavigationTiming).type)));
  const discardedRouteState = useRef<unknown>(undefined);
  const initial = (restoredCanonical || state === discardedRouteState.current ? null : state) as { assistantDraft?: string; assistantLocation?: SearchLocation | null;pricingSelection?:PricingSelection;pricingContext?:AiContext } | null;
  const pricingCapability=usePricingCapability();
  const createdId = useRef<string | undefined>(undefined);
  const [workspaceEpoch, setWorkspaceEpoch] = useState(0);
  const c = useAiConversation(conversationId, id => {
    createdId.current = id;
    // A canonical URL restores saved state, never the first request's inputs.
    if (!conversationId) navigate(`/customer/assistant/${encodeURIComponent(id)}`, { replace: true, state: withoutAssistantDrafts(state) });
  });
  const clearRouteDrafts = useCallback(() => {
    if (!state || typeof state !== 'object' || !assistantDraftKeys.some(key => Object.hasOwn(state, key))) return;
    navigate({ pathname: location.pathname, search: location.search, hash: location.hash },
      { replace: true, state: withoutAssistantDrafts(state) });
  }, [location, navigate, state]);
  // Older open clients may have left raw drafts in a canonical history entry.
  useEffect(() => { if (restoredCanonical) clearRouteDrafts(); }, [restoredCanonical, clearRouteDrafts]);
  const [selected, setSelected] = useState<{ conversationId: string; service: ServicePresentation } | null>(null);
  const [detailsLookup, setDetailsLookup] = useState<{ kind: 'loading' | 'unavailable' | 'error'; serviceId: string } | null>(null);
  const detailsRequest = useRef<AbortController | null>(null);
  const closeDetails = useCallback(() => setSelected(null), []);
  useEffect(() => {
    detailsRequest.current?.abort();
    detailsRequest.current = null;
    setDetailsLookup(null);
    setSelected(null);
    return () => { detailsRequest.current?.abort(); };
  }, [conversationId]);
  const openCurrentService = async (recommendation: AiRecommendation, response: PublicResponse, turnId: string) => {
    if (!c.conversation || c.freshness !== 'confirmed' || ['loading', 'sending', 'processing', 'uncertain'].includes(c.phase)
      || response.status !== 'recommendations' || !response.recommendations.includes(recommendation)) return;
    const savedSource = c.messages.some(message => message.role === 'assistant' && message.turn_id === turnId && message.response === response);
    const confirmedTurn = c.turn?.status === 'completed' && c.turn.turn_id === turnId && c.turn.response === response;
    if (!savedSource && !confirmedTurn) return;
    detailsRequest.current?.abort();
    const request = new AbortController();
    detailsRequest.current = request;
    setDetailsLookup({ kind: 'loading', serviceId: recommendation.service_id });
    setSelected(null);
    try {
      const { service } = await providerApi.getService(recommendation.service_id, request.signal);
      if (service.id !== recommendation.service_id || service.providerId !== recommendation.provider_id || service.status !== 'active'
        || !Number.isSafeInteger(service.priceMinor) || service.priceMinor < 0) throw new Error('Current service identity or price is invalid.');
      const [{ provider }, { category }] = await Promise.all([
        providerApi.getPublic(service.providerId, request.signal), categoriesApi.get(service.categoryId, request.signal),
      ]);
      if (request.signal.aborted || detailsRequest.current !== request) return;
      if (provider.id !== service.providerId || category.id !== service.categoryId || !category.isActive) throw new Error('Current public service details do not match.');
      setSelected({ conversationId: c.conversation.id, service: {
        serviceId: service.id, providerId: service.providerId, title: service.title, description: service.description,
        businessName: provider.businessName, categoryId: category.id, categoryName: category.name,
        currency: service.currency, priceMinor: service.priceMinor, referencePrice: true,
        ratingAverage: provider.ratingAverage, ratingCount: provider.ratingCount, verificationStatus: provider.verificationStatus,
      } });
      setDetailsLookup(null);
    } catch (error) {
      if (request.signal.aborted || detailsRequest.current !== request) return;
      setDetailsLookup({ kind: error instanceof ApiError && error.status === 404 ? 'unavailable' : 'error', serviceId: recommendation.service_id });
    } finally {
      if (detailsRequest.current === request) detailsRequest.current = null;
    }
  };
  // Opening a chat does not change its activity time. Older local IDs are hydrated
  // from the existing owner-only GET, in small batches, then sorted by server time.
  const [, setSidebarVersion] = useState(0);
  const recents = recentConversations(owner);
  useEffect(() => {
    const missing = recentConversations(owner).filter(id => !conversationActivity(owner, id));
    if (!missing.length) return;
    const request = new AbortController();
    let next = 0;
    const readActivity = async () => {
      while (next < missing.length && !request.signal.aborted) {
        const id = missing[next++];
        try {
          const page = await aiV3Api.get(id, { limit: 1 }, request.signal);
          if (!request.signal.aborted && page.id === id && recentConversations(owner).includes(id))
            rememberConversation(owner, id, false, page.updated_at);
        } catch { /* Keep the saved order when metadata cannot be read. */ }
      }
    };
    void Promise.all(Array.from({ length: Math.min(3, missing.length) }, () => readActivity()))
      .then(() => { if (!request.signal.aborted) setSidebarVersion(version => version + 1); });
    return () => request.abort();
  }, [owner]);
  useEffect(() => {
    const refresh = (event: StorageEvent) => {
      if (event.key?.startsWith('workshop-ai.recent-ai.')) setSidebarVersion(version => version + 1);
    };
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, []);
  // Recent chats are labelled by the start of the user's first request instead of a raw ID.
  const titles = conversationTitles(owner);
  const firstRequest = c.messages.find(m => m.role === 'user' && m.text?.trim())?.text ?? null;
  useEffect(() => {
    if (!c.conversation?.id || !firstRequest) return;
    rememberConversationTitle(owner, c.conversation.id, firstRequest);
    setSidebarVersion(n => n + 1);
  }, [owner, c.conversation?.id, firstRequest]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  useEffect(() => { setDrawerOpen(false); }, [conversationId]);
  const actionsMenu = useRef<HTMLDetailsElement>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const deleteBlocked = ['sending', 'processing', 'loading', 'uncertain'].includes(c.phase);
  const startNewConversation = () => { discardedRouteState.current = state; c.startNew(); createdId.current = undefined; setWorkspaceEpoch(n => n + 1); setSelected(null); setDrawerOpen(false); };
  const deleteConversation = async () => {
    setDeleteBusy(true);
    const removed = await c.remove();
    setDeleteBusy(false); setConfirmDelete(false);
    if (removed) { discardedRouteState.current = state; createdId.current = undefined; setWorkspaceEpoch(n => n + 1); navigate('/customer/assistant', { replace: true }); }
  };
  useEffect(() => { if (!conversationId && initial?.assistantDraft) c.setDraft(initial.assistantDraft.slice(0, 2000)); }, [conversationId, initial?.assistantDraft, c.setDraft]);
  useEffect(() => { setSelected(previous => previous && previous.conversationId !== c.conversation?.id ? null : previous); }, [c.conversation?.id]);
  return <main className={`assistant-page assistant-layout${drawerOpen ? ' assistant-layout--drawer-open' : ''}`}>
    <aside id="assistant-conversations" className="assistant-sidebar" aria-label={t('assistant.page.conversations')}>
      <div className="assistant-sidebar-header">
        <h2>{t('assistant.page.conversations')}</h2>
        <button type="button" className="assistant-drawer-close" aria-label={t('assistant.page.closeConversations')} onClick={() => setDrawerOpen(false)}>×</button>
      </div>
      <Link className="assistant-new-chat" to="/customer/assistant" onClick={startNewConversation}>+ {t('assistant.page.newConversation')}</Link>
      <h3 className="assistant-sidebar-title">{t('assistant.recents.title')}</h3>
      {recents.length > 0 ? <ul className="assistant-recent-list">{recents.map((id, index) => <li key={id}>
        <Link to={`/customer/assistant/${id}`} aria-current={id === conversationId ? 'page' : undefined} onClick={() => setDrawerOpen(false)}>{titles[id] ?? t('assistant.recents.untitled', { number: index + 1 })}</Link>
      </li>)}</ul> : <p className="assistant-sidebar-empty">{t('assistant.recents.empty')}</p>}
      <p className="assistant-sidebar-note">{t('assistant.recents.notice')}</p>
    </aside>
    {drawerOpen && <button type="button" className="assistant-drawer-backdrop" aria-label={t('assistant.page.closeConversations')} onClick={() => setDrawerOpen(false)} />}
    <div className="assistant-main">
    <header className="assistant-header assistant-topbar">
      <button type="button" className="assistant-drawer-toggle" aria-controls="assistant-conversations" aria-expanded={drawerOpen} onClick={() => setDrawerOpen(true)}><span aria-hidden="true">☰</span>{t('assistant.page.openConversations')}</button>
      {/* The navbar already names the page; the visible title is the current conversation. */}
      {/* A new request is introduced by the workspace itself; saved requests show their title. */}
      <div className="assistant-topbar-title"><h1 className="assistant-visually-hidden">{t('assistant.page.title')}</h1>
        {c.conversation && <p>{titles[c.conversation.id] ?? t('assistant.page.savedRequest')}</p>}</div>
      {c.conversation && <details className="assistant-menu" ref={actionsMenu}>
        <summary aria-label={t('assistant.page.actions')}>⋯</summary>
        <div className="assistant-menu-items">
          <button type="button" disabled={deleteBlocked} onClick={() => { if (actionsMenu.current) actionsMenu.current.open = false; setConfirmDelete(true); }}>{t('assistant.page.deleteConversation')}</button>
        </div>
      </details>}
    </header>
    {detailsLookup && <p className="assistant-detail-lookup" role={detailsLookup.kind === 'loading' ? 'status' : 'alert'}>
      {t(`assistant.matches.${detailsLookup.kind === 'loading' ? 'loadingCurrent' : detailsLookup.kind === 'unavailable' ? 'serviceUnavailable' : 'loadCurrentFailed'}`)}
    </p>}
    <AssistantConversationWorkspace key={`${workspaceEpoch}:${conversationId === createdId.current ? 'new' : conversationId ?? 'new'}`} controller={c} onDetails={(r, response, turnId) => { void openCurrentService(r, response, turnId); }} onSubmitted={clearRouteDrafts} initialLocation={initial?.assistantLocation ?? null} pricingCapability={pricingCapability} initialPricingSelection={initial?.pricingSelection} initialPricingContext={initial?.pricingContext}/>
    </div>
    {selected && selected.conversationId === c.conversation?.id && <AssistantDetails service={selected.service} onClose={closeDetails} />}
    {confirmDelete && c.conversation && <Modal title={t('assistant.page.deleteConfirmTitle')} description={t('assistant.page.deleteConfirmBody')} busy={deleteBusy} onClose={() => setConfirmDelete(false)}
      footer={<><button type="button" className="secondary-action" disabled={deleteBusy} onClick={() => setConfirmDelete(false)}>{t('assistant.page.cancel')}</button>
        <button type="button" className="danger-action" disabled={deleteBusy || deleteBlocked} onClick={() => void deleteConversation()}>{t('assistant.page.deleteConfirm')}</button></>}>
      <p>{titles[c.conversation.id] ?? t('assistant.page.title')}</p>
    </Modal>}
  </main>;
}
export function AssistantPage() {
  const { user } = useAuth();
  return user ? <AssistantWorkspace key={user.id} owner={user.id} /> : null;
}
