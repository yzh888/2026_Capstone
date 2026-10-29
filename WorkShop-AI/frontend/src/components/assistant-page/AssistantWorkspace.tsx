import { Link } from 'react-router-dom';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { AiConversationController } from '../../hooks/useAiConversation';
import type { AiContext, AiRecommendation, PricingSelection, PublicResponse, TaskField } from '../../types/aiV3';
import type { SearchLocation } from '../../types/api';

import { AiV3RecommendationList, caveatText } from '../assistant/AiV3RecommendationCard';
import { clarificationOptionKeys, clarificationQuestionKeys, replyMessages } from '../../api/aiV3Protocol';
import { useAssistantDraftContext } from './useAssistantDraftContext';
import { AssistantComposer } from './AssistantComposer';
import styles from './AssistantWorkspace.module.css';

import { useTranslation } from 'react-i18next';
import { userMessageText, type UserMessage } from '../../utils/errors';
import { formatLocale } from '../../i18n';
import { PricingAnalysisView } from '../assistant/PricingAnalysisView';
import type { PricingCapability } from '../../hooks/usePricingCapability';
import { canUseAiRecommendation, canUsePricingContext, canSelectPricingPackage, useRecommendationExpiry } from '../../utils/locationAuthority';

function AssistantResponse({ response, active, disabled, answer, onDetails, onPackage, authorityActive }: { onPackage?:(id:string)=>void; authorityActive:boolean; response: PublicResponse; active: boolean; disabled: boolean; answer: (text: string) => void; onDetails: (r: AiRecommendation) => void }) {
  const { t, i18n } = useTranslation();
  const fieldName = (field: TaskField) => t(`assistant.fields.${field}`, { defaultValue: field.replaceAll('_', ' ') });
  // Fixed server texts are translated by their stable values; anything unrecognised is shown as sent.
  const known = (key: string | undefined, fallback: string) => key && i18n.exists(key) ? t(key as never) as string : fallback;
  const message = known(replyMessages[response.status] === response.message ? `assistant.reply.${response.status}` : undefined, response.message);
  const question = (value: string) => known(clarificationQuestionKeys[value] && `assistant.questions.${clarificationQuestionKeys[value]}`, value);
  const optionLabel = (value: string) => known(clarificationOptionKeys[value] && `assistant.options.${clarificationOptionKeys[value]}`, value);
  if(response.status==='pricing_analysis')return <PricingAnalysisView response={response} active={active&&!disabled&&authorityActive} onPackage={onPackage}/>;
  return <>
    <p>{message}</p>
    {response.status === 'clarification' && response.clarification && <section className="assistant-clarification" aria-label={t('assistant.conversation.clarification')}>
      <h3>{question(response.clarification.question)}</h3>
      <p>{t('assistant.conversation.detailsToConfirm', { fields: response.clarification.missing_fields.map(fieldName).join(', ') })}</p>
      {active && <div className="assistant-options">{response.clarification.options.map(option => <button key={option} type="button" disabled={disabled} onClick={() => answer(option)}>{optionLabel(option)}</button>)}</div>}
    </section>}
    {response.status === 'recommendations' && <AiV3RecommendationList recommendations={response.recommendations} onDetails={onDetails} detailsDisabled={!active||disabled||!authorityActive} />}
    {'caveats' in response && response.caveats.length > 0 && <ul aria-label={t('assistant.conversation.responseCaveats')}>{response.caveats.map((c, i) => <li key={i}>{caveatText(i18n, c)}</li>)}</ul>}
    {'coverage' in response && <p>{t('assistant.conversation.coverage')} {response.coverage.search_complete ? t('assistant.conversation.coverageComplete') : t('assistant.conversation.coverageIncomplete')}</p>}
    {response.status === 'no_match' && <p>{t('assistant.conversation.noMatchHint')}</p>}
  </>;
}
export function AssistantWorkspace({ controller: c, onDetails, onSubmitted, initialLocation = null, pricingCapability, initialPricingSelection, initialPricingContext }: { controller: AiConversationController; onDetails: (r: AiRecommendation) => void; onSubmitted?: () => void; initialLocation?: SearchLocation | null; pricingCapability?:PricingCapability|null; initialPricingSelection?:PricingSelection; initialPricingContext?:AiContext }) {
  const { t } = useTranslation();
  const history = useRef<HTMLDivElement>(null);
  const followBottom = useRef(true);
  // History entries may be sanitized while this workspace is waiting for admission.
  // Keep its explicit draft locally; the controller owns immutable transport retries.
  const initialHandoff = useRef({ selection: initialPricingSelection, context: initialPricingContext }).current;
  const handoffConsumed = useRef(false);
  const handoffPending = !handoffConsumed.current && Boolean(initialHandoff.selection || initialHandoff.context) && !pricingCapability?.enabled;
  const drafts = useAssistantDraftContext(initialLocation);
  const objective = c.conversation?.task_state.needs.find(n => n.id === 'basic_service' && n.importance === 'preference');
  const [confirmation, setConfirmation] = useState<{conversationId: string; revision: number; previous: string; text: string; needId: string} | null>(null);
  const confirmationCurrent = Boolean(confirmation && c.canSend && c.freshness === 'confirmed' && c.conversation?.id === confirmation.conversationId && c.conversation.state_revision === confirmation.revision && objective?.id === confirmation.needId && objective.description === confirmation.previous && c.draft.trim() === confirmation.text);
  useEffect(() => { if (!confirmationCurrent) setConfirmation(null); }, [confirmationCurrent]);
  const [scheduleError, setScheduleError] = useState<UserMessage | null>(null);
  const send = (text: string, selection?: PricingSelection, replace = false) => {
    if (!c.canSend || handoffPending || c.freshness !== 'confirmed' || !text.trim() || text.trim().length > 2000) return;
    if (replace && !confirmationCurrent) return;
    // An open replacement review must be explicitly confirmed or cancelled.
    if (confirmationCurrent && !replace) return;
    try {
      const prepared = drafts.prepare(Boolean(c.conversation?.task_state.starts_at));
      const handoff = pricingCapability?.enabled && !handoffConsumed.current ? initialHandoff.context : undefined;
      // Route drafts cannot grant objective-replacement permission.
      const { objective_change: _unconfirmedObjectiveChange, ...handoffContext } = handoff ?? {};
      const context: AiContext = { ...handoffContext, ...prepared.context,
        ...(replace && confirmation ? { objective_change: { action: 'replace' as const, need_id: confirmation.needId, description: confirmation.text } } : {}),
      };
      setScheduleError(null); setConfirmation(null); followBottom.current = true;
      const delivery = c.send(text, Object.keys(context).length ? context : null, turnId => {
        prepared.admitted(turnId);
        handoffConsumed.current = true;
      }, pricingCapability?.enabled ? { version: pricingCapability.response_version,
        selection: selection ?? (!handoffConsumed.current ? initialHandoff.selection : undefined) } : undefined);
      // send() synchronously captures its receipt before the first network await.
      // Removing route drafts must not consume the local draft before admission.
      onSubmitted?.();
      void delivery;
    } catch (error) { setScheduleError({ error }); }
  };
  const submit = (event: FormEvent) => { event.preventDefault(); send(c.draft); };
  useEffect(() => {
    const el = history.current;
    if (el && followBottom.current) el.scrollTop = el.scrollHeight;
  }, [c.messages.length, c.phase]);
  const latest = [...c.messages].reverse().find(m => m.role === 'assistant' && m.response);
  useRecommendationExpiry(latest?.response??null);
  const authorityActive=canUseAiRecommendation(c.conversation,c.turn?.response??latest?.response??null);
  const packageAction=pricingCapability?.enabled?(id:string)=>send('Compare this service price with comparable local listings.',{package_id:id}):undefined;
  const replayPresent = c.messages.some(m => m.role === 'assistant' && m.turn_id === c.turn?.turn_id);
  return <section className={`conversation-assistant ${styles.workspace}`} aria-label={t('assistant.conversation.ariaLabel')}>
    {pricingCapability?.enabled && <section aria-label={pricingCapability.environment==='synthetic_development_only'?'Synthetic Pricing development':'Approved Pricing pilot'}>
      <p>{pricingCapability.environment==='synthetic_development_only'?'Synthetic Pricing development — not real-market evidence.':'Approved Pricing pilot — provider-listed reference, not a paid-job price.'}</p>
    </section>}
    {c.freshness==='unconfirmed' && <p role="status">{t('assistant.workspace.unconfirmed')}</p>}
    {handoffPending && <p role="status">{t('assistant.workspace.quoteNotReady')}</p>}
    <div className={`assistant-history ${styles.history}`} ref={history} onScroll={event => { const el = event.currentTarget; followBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }} role="log" aria-live="polite" aria-label={t('assistant.conversation.historyLabel')}>
      {!c.messages.length && ['empty', 'idle'].includes(c.phase) && <div className="assistant-empty"><h2>{t('assistant.conversation.emptyTitle')}</h2><p>{t('assistant.conversation.emptyBody')}</p></div>}
      {c.messages.map(m => <article className={`assistant-bubble assistant-bubble--${m.role}`} key={m.id} aria-label={m.role === 'user' ? t('assistant.conversation.userMessage') : t('assistant.conversation.assistantMessage')}>
        <strong>{m.role === 'user' ? t('assistant.conversation.you') : t('assistant.conversation.assistantName')}</strong>
        {m.role === 'user' ? <><p>{m.text}</p>{m.status === 'failed' || m.status === 'interrupted' ? <small>{t('assistant.conversation.turnIncomplete')}</small> : null}</> : m.response ? <AssistantResponse response={m.response} active={m.id === c.messages.at(-1)?.id} authorityActive={m.response.status==='pricing_analysis'?canUsePricingContext(c.conversation,m.response)||canSelectPricingPackage(c.conversation,m.response):canUseAiRecommendation(c.conversation,m.response)} onPackage={packageAction} disabled={!c.canSend || c.freshness !== 'confirmed' || confirmationCurrent} answer={c.setDraft} onDetails={onDetails} /> : null}
      </article>)}
      {c.turn?.response && !replayPresent && !['sending', 'loading'].includes(c.phase) && <article className="assistant-bubble assistant-bubble--assistant"><strong>{t('assistant.conversation.assistantName')}</strong><AssistantResponse response={c.turn.response} active authorityActive={c.turn.response.status==='pricing_analysis'?canUsePricingContext(c.conversation,c.turn.response)||canSelectPricingPackage(c.conversation,c.turn.response):authorityActive} onPackage={packageAction} disabled={!c.canSend || c.freshness !== 'confirmed' || confirmationCurrent} answer={c.setDraft} onDetails={onDetails} /></article>}
      {['loading', 'sending', 'processing'].includes(c.phase) && <p role="status">{c.phase === 'loading' ? t('assistant.conversation.loadingSaved') : c.phase === 'sending' ? t('assistant.conversation.sending') : t('assistant.conversation.processing')}</p>}
    </div>
    {c.nextCursor && <button type="button" disabled={['loading', 'sending', 'processing'].includes(c.phase) || c.cooldownUntil > Date.now()} onClick={() => void c.loadMore()}>{t('assistant.conversation.loadMore')}</button>}
    {c.nextCursor && <p role="status">{t('assistant.conversation.moreAvailable')}</p>}
    {c.cooldownUntil > Date.now() && <p role="status">{t('assistant.conversation.cooldown', { time: new Date(c.cooldownUntil).toLocaleTimeString(formatLocale()) })}</p>}
    {c.notice && <div className="assistant-notice" role="alert"><p>{userMessageText(c.notice)}</p></div>}
    <div className="assistant-recovery">
      {(c.conversation || c.recoveryAvailable) && <button type="button" disabled={['loading', 'sending', 'processing'].includes(c.phase) || c.cooldownUntil > Date.now()} onClick={() => void c.reload()}>{t('assistant.conversation.reload')}</button>}
      {c.canRetry && <button type="button" onClick={() => void c.retry()}>{t('assistant.conversation.retry')}</button>}
      <Link to="/customer/search">{t('assistant.conversation.browse')}</Link>
    </div>
    {c.conversation?.task_state.problem_description && <p className="assistant-task-summary">{t('assistant.conversation.currentRequest', { description: c.conversation.task_state.problem_description })}</p>}
    <AssistantComposer controller={c} blocked={handoffPending} drafts={drafts} error={scheduleError}
      clearError={() => setScheduleError(null)} onSubmit={submit}
      objective={objective?.description} confirmation={confirmationCurrent ? confirmation : null}
      review={() => { if (objective && c.conversation && c.canSend && c.freshness === 'confirmed' && c.draft.trim() && c.draft.trim().length <= 500) {
        setConfirmation({ conversationId: c.conversation.id, revision: c.conversation.state_revision, needId: objective.id, previous: objective.description, text: c.draft.trim() });
      } }} cancel={() => setConfirmation(null)} confirm={() => send(c.draft, undefined, true)} />
  </section>;
}
