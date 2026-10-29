import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useNavigationType, useParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useAiConversation } from '../hooks/useAiConversation';
import { recentConversations } from '../storage/aiRecent';
import { AssistantWorkspace as AssistantConversationWorkspace } from '../components/assistant-page/AssistantWorkspace';
import { canUseAiRecommendation, useRecommendationExpiry } from '../utils/locationAuthority';
import { toServicePresentation } from '../components/assistant/AiV3RecommendationCard';
import { ServiceDetailModal } from '../components/search/ServiceDetailModal';
import type { AiRecommendation, AiContext, PricingSelection } from '../types/aiV3';
import { usePricingCapability } from '../hooks/usePricingCapability';
import type { SearchLocation } from '../types/api';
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

function AssistantDetails({recommendation,onClose}:{recommendation:AiRecommendation;onClose:()=>void}) {
  const {locations,status}=useLocations();
  return <ServiceDetailModal service={toServicePresentation(recommendation)} locations={locations} locationsStatus={status} onClose={onClose}/>;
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
  const [selected, setSelected] = useState<{ conversationId: string; recommendation: AiRecommendation } | null>(null);
  const latestResponse = c.messages.at(-1)?.role === 'assistant' ? c.messages.at(-1)?.response : null;
  useRecommendationExpiry(latestResponse);
  const selectionActive = Boolean(selected && c.canSend && c.freshness === 'confirmed'
    && selected.conversationId === c.conversation?.id && canUseAiRecommendation(c.conversation, latestResponse)
    && latestResponse?.status === 'recommendations' && latestResponse.recommendations.includes(selected.recommendation));
  const closeDetails = useCallback(() => setSelected(null), []);
  useEffect(() => { if (!selectionActive) setSelected(null); }, [selectionActive]);
  const recents = recentConversations(owner);
  useEffect(() => { if (!conversationId && initial?.assistantDraft) c.setDraft(initial.assistantDraft.slice(0, 2000)); }, [conversationId, initial?.assistantDraft, c.setDraft]);
  useEffect(() => { setSelected(previous => previous && previous.conversationId !== c.conversation?.id ? null : previous); }, [c.conversation?.id]);
  return <main className="assistant-page"><header className="assistant-header"><div><p className="search-eyebrow">{t('assistant.page.eyebrow')}</p><h1>{t('assistant.page.title')}</h1></div>
    <Link to="/customer/assistant" onClick={() => { discardedRouteState.current = state; c.startNew(); createdId.current = undefined; setWorkspaceEpoch(n => n + 1); setSelected(null); }}>{t('assistant.page.newConversation')}</Link>
    {c.conversation && <button type="button" disabled={['sending', 'processing', 'loading', 'uncertain'].includes(c.phase)} onClick={async () => { if (await c.remove()) { discardedRouteState.current = state; createdId.current = undefined; setWorkspaceEpoch(n => n + 1); navigate('/customer/assistant', { replace: true }); } }}>{t('assistant.page.deleteConversation')}</button>}
  </header>
    {recents.length > 0 && <details className="assistant-recents"><summary>{t('assistant.recents.title')}</summary><p>{t('assistant.recents.notice')}</p><ul>{recents.map(id => <li key={id}><Link to={`/customer/assistant/${id}`}>{t('assistant.recents.conversation', { id: id.slice(0, 8) })}</Link></li>)}</ul></details>}
    <AssistantConversationWorkspace key={`${workspaceEpoch}:${conversationId === createdId.current ? 'new' : conversationId ?? 'new'}`} controller={c} onDetails={r => {
      if (c.canSend && c.freshness === 'confirmed' && c.conversation && canUseAiRecommendation(c.conversation, latestResponse)
        && latestResponse?.status === 'recommendations' && latestResponse.recommendations.includes(r)) setSelected({ conversationId: c.conversation.id, recommendation: r });
    }} onSubmitted={clearRouteDrafts} initialLocation={initial?.assistantLocation ?? null} pricingCapability={pricingCapability} initialPricingSelection={initial?.pricingSelection} initialPricingContext={initial?.pricingContext}/>
    {selected && selectionActive && <AssistantDetails recommendation={selected.recommendation} onClose={closeDetails} />}
  </main>;
}
export function AssistantPage() {
  const { user } = useAuth();
  return user ? <AssistantWorkspace key={user.id} owner={user.id} /> : null;
}
