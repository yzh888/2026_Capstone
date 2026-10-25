import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useAiConversation } from '../hooks/useAiConversation';
import { useLocations } from '../hooks/useLocations';
import { ConversationAssistant } from '../components/assistant/ConversationAssistant';
import { toServicePresentation } from '../components/assistant/AiV3RecommendationCard';
import { ServiceDetailModal } from '../components/search/ServiceDetailModal';
import type { AiRecommendation, AiContext, PricingSelection } from '../types/aiV3';
import { usePricingCapability } from '../hooks/usePricingCapability';
import type { SearchLocation } from '../types/api';
import '../search.css';
import '../assistant.css';

function AssistantWorkspace() {
  const { conversationId } = useParams();
  const navigate = useNavigate();
  const { state } = useLocation();
  const initial = state as { assistantDraft?: string; assistantLocation?: SearchLocation | null;pricingSelection?:PricingSelection;pricingContext?:AiContext } | null;
  const pricingCapability=usePricingCapability();
  const c = useAiConversation(conversationId, id => {
    if (!conversationId) navigate(`/customer/assistant/${encodeURIComponent(id)}`, { replace: true,...(initial?.pricingSelection?{state:initial}:{}) });
  });
  const [selected, setSelected] = useState<{ conversationId: string; recommendation: AiRecommendation } | null>(null);
  const { locations, status } = useLocations();
  useEffect(() => { if (!conversationId && initial?.assistantDraft) c.setDraft(initial.assistantDraft.slice(0, 2000)); }, []);
  useEffect(() => { setSelected(previous => previous && previous.conversationId !== c.conversation?.id ? null : previous); }, [c.conversation?.id]);
  return <main className="assistant-page"><header className="assistant-header"><div><p className="search-eyebrow">Local service help</p><h1>AI Assistant</h1></div>
    <Link to="/customer/assistant" onClick={() => c.startNew()}>New AI conversation</Link>
    {c.conversation && <button type="button" disabled={['sending', 'processing', 'loading', 'uncertain'].includes(c.phase)} onClick={async () => { if (await c.remove()) navigate('/customer/assistant', { replace: true }); }}>Delete AI conversation</button>}
  </header>
    <ConversationAssistant key={c.conversation?.id ?? 'new'} controller={c} onDetails={r => { if (c.conversation) setSelected({ conversationId: c.conversation.id, recommendation: r }); }} initialLocation={initial?.assistantLocation ?? null} pricingCapability={pricingCapability} initialPricingSelection={initial?.pricingSelection} initialPricingContext={initial?.pricingContext}/>
    {selected && selected.conversationId === c.conversation?.id && <ServiceDetailModal service={toServicePresentation(selected.recommendation)} locations={locations} locationsStatus={status} onClose={() => setSelected(null)} />}
  </main>;
}
export function AssistantPage() {
  const { user } = useAuth();
  return <AssistantWorkspace key={user?.id ?? 'signed-out'} />;
}
