import { useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { userMessageText } from '../../utils/errors';
import type { AiConversationController } from '../../hooks/useAiConversation';
import type { AiRecommendation, PublicResponse, TaskField } from '../../types/aiV3';
import { AiV3RecommendationList } from './AiV3RecommendationCard';
import { canUseAiRecommendation, canUsePricingContext, canSelectPricingPackage, useRecommendationExpiry } from '../../utils/locationAuthority';
import { PricingAnalysisView } from './PricingAnalysisView';

const fieldNames: Partial<Record<TaskField, string>> = { category_ids: 'Service type', problem_description: 'Job details', location_ref: 'Location', starts_at: 'Start time', ends_at: 'End time', budget_min_minor: 'Minimum budget', budget_max_minor: 'Maximum budget', currency: 'Currency', timezone: 'Timezone', needs: 'Requirements', urgency: 'Urgency', verified_only: 'Verification preference', require_schedule_overlap: 'Schedule preference' };
function AssistantResponse({ response, active, disabled, authorityActive, packageChoiceActive, answer, onDetails, onPackage }: { response: PublicResponse; active: boolean; disabled: boolean; authorityActive: boolean; packageChoiceActive:boolean; answer: (text: string) => void; onDetails: (r: AiRecommendation) => void; onPackage?:(id:string)=>void }) {
  return <>
    {response.status!=='pricing_analysis'&&<p>{response.message}</p>}
    {response.status==='pricing_analysis'&&<PricingAnalysisView response={response} active={active&&!disabled&&packageChoiceActive} onPackage={onPackage}/>}
    {response.status === 'clarification' && response.clarification && <section className="assistant-clarification" aria-label="Clarification question">
      <h3>{response.clarification.question}</h3>
      <p>Details to confirm: {response.clarification.missing_fields.map(f => fieldNames[f] ?? f.replaceAll('_', ' ')).join(', ')}</p>
      {active && <div className="assistant-options">{response.clarification.options.map(option => <button key={option} type="button" disabled={disabled} onClick={() => answer(option)}>{option}</button>)}</div>}
    </section>}
    {response.status === 'recommendations' && <AiV3RecommendationList recommendations={response.recommendations} onDetails={onDetails} detailsDisabled={!active || disabled || !authorityActive} />}
    {'caveats' in response && response.caveats.length > 0 && <ul aria-label="Response caveats">{response.caveats.map((c, i) => <li key={i}>{c.message}</li>)}</ul>}
    {response.status === 'no_match' && <p>You can continue this conversation to adjust your requirements or location.</p>}
  </>;
}
export function AiConversationHistory({ controller: c, onDetails, onAnswer, browseAction, onPackage }: {
  controller: AiConversationController; onDetails: (r: AiRecommendation) => void;
  onAnswer: (text: string) => void; browseAction?: ReactNode; onPackage?:(id:string)=>void;
}) {
  const history = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  useEffect(() => { const el = history.current; if (el && followLatest.current) el.scrollTop = el.scrollHeight; }, [c.messages.length, c.phase]);
  const latest = c.messages.at(-1);
  useRecommendationExpiry(latest?.response ?? c.turn?.response);
  const replayPresent = c.messages.some(m => m.role === 'assistant' && m.turn_id === c.turn?.turn_id);
  return <section className="conversation-assistant" aria-label="AI service assistant">
    {c.freshness === 'unconfirmed' && <p role="status">Previously loaded history is unconfirmed. Recover saved state before sending another message.</p>}
    {c.conversation && !c.messages.length && c.phase === 'idle' && <p role="status">This conversation currently has no saved messages. If you refreshed while a first message was in flight, it may still arrive. Use Reload saved conversation to recheck before sending another message. This page cannot recover the original draft or request receipt after refresh.</p>}
    <div className="assistant-history" ref={history} role="log" aria-label="AI conversation" aria-live="polite" onScroll={() => { const el = history.current; if (el) followLatest.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64; }}>
      {!c.messages.length && c.phase === 'empty' && <div className="assistant-empty"><h2>What can we help you with?</h2><p>Describe your service need. I can ask follow-up questions and show grounded listing options.</p></div>}
      {c.messages.map(m => <article className={`assistant-bubble assistant-bubble--${m.role}`} key={m.id} aria-label={m.role === 'user' ? 'Your message' : 'Assistant response'}>
        <strong>{m.role === 'user' ? 'You' : 'AI Assistant'}</strong>
        {m.response && m.id !== latest?.id && <small className="assistant-history-label">Earlier response</small>}
        {m.role === 'user' ? <><p>{m.text}</p>{m.status === 'failed' || m.status === 'interrupted' ? <small>This turn did not complete.</small> : null}</> : m.response ? <AssistantResponse response={m.response} active={m.id === latest?.id && latest.role === 'assistant'} authorityActive={canUseAiRecommendation(c.conversation, m.response)||canUsePricingContext(c.conversation, m.response)} packageChoiceActive={canSelectPricingPackage(c.conversation,m.response)} disabled={!c.canSend} answer={onAnswer} onDetails={onDetails} onPackage={onPackage} /> : null}
      </article>)}
      {c.turn?.response && !replayPresent && !['sending', 'loading'].includes(c.phase) && <article className="assistant-bubble assistant-bubble--assistant"><strong>AI Assistant</strong><AssistantResponse response={c.turn.response} active authorityActive={canUseAiRecommendation(c.conversation, c.turn.response)||canUsePricingContext(c.conversation, c.turn.response)} packageChoiceActive={canSelectPricingPackage(c.conversation,c.turn.response)} disabled={!c.canSend} answer={onAnswer} onDetails={onDetails} onPackage={onPackage}/></article>}
      {['loading', 'sending', 'processing'].includes(c.phase) && <p role="status">{c.phase === 'loading' ? 'Loading saved conversation…' : c.phase === 'sending' ? 'Sending your request…' : 'Your AI turn is processing…'}</p>}
    </div>
    {c.notice && <div className="assistant-notice" role="alert"><p>{userMessageText(c.notice)}</p></div>}
    {c.nextCursor && <button type="button" disabled={!c.canSend && ['loading','sending','processing'].includes(c.phase)} onClick={() => void c.loadMore()}>Load more saved messages</button>}
    <div className="assistant-recovery">
      {(c.conversation || c.recoveryAvailable) && <button type="button" disabled={['loading', 'sending', 'processing'].includes(c.phase)} onClick={() => void c.reload()}>Reload saved conversation</button>}
      {c.canRetry && <button type="button" onClick={() => void c.retry()}>Retry same request</button>}
      {browseAction ?? <Link to="/customer/search">Browse services manually</Link>}
    </div>
    {c.conversation?.task_state.problem_description && <p className="assistant-task-summary">Current request: {c.conversation.task_state.problem_description}</p>}
    {c.phase === 'uncertain' && !c.conversation && <p role="status">The conversation ID has not been confirmed. Keep this tab open to retry the same request. Refresh cannot recover an unknown ID.</p>}
  </section>;
}
