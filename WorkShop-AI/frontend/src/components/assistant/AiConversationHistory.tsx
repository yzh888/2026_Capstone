import { useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { userMessageText } from '../../utils/errors';
import type { AiConversationController } from '../../hooks/useAiConversation';
import type { AiRecommendation, PublicResponse } from '../../types/aiV3';
import { AiV3RecommendationList, caveatText } from './AiV3RecommendationCard';
import { useTranslation } from 'react-i18next';
import { clarificationOptionKeys, clarificationQuestionKeys, replyMessages } from '../../api/aiV3Protocol';
import { canUseAiRecommendation, canUsePricingContext, canSelectPricingPackage, useRecommendationExpiry } from '../../utils/locationAuthority';
import { PricingAnalysisView } from './PricingAnalysisView';

function AssistantResponse({ response, active, disabled, authorityActive, packageChoiceActive, answer, onDetails, onPackage }: { response: PublicResponse; active: boolean; disabled: boolean; authorityActive: boolean; packageChoiceActive:boolean; answer: (text: string) => void; onDetails: (r: AiRecommendation) => void; onPackage?:(id:string)=>void }) {
  const { t, i18n } = useTranslation();
  const known = (key: string | undefined, fallback: string) => key && i18n.exists(key) ? t(key as never) as string : fallback;
  const message = known(replyMessages[response.status] === response.message ? `assistant.reply.${response.status}` : undefined, response.message);
  const question = (value: string) => known(clarificationQuestionKeys[value] && `assistant.questions.${clarificationQuestionKeys[value]}`, value);
  const optionLabel = (value: string) => known(clarificationOptionKeys[value] && `assistant.options.${clarificationOptionKeys[value]}`, value);
  return <>
    {response.status!=='pricing_analysis'&&<p>{message}</p>}
    {response.status==='pricing_analysis'&&<PricingAnalysisView response={response} active={active&&!disabled&&packageChoiceActive} onPackage={onPackage}/>}
    {response.status === 'clarification' && response.clarification && <section className="assistant-clarification" aria-label={t('assistant.conversation.clarification')}>
      <h3>{question(response.clarification.question)}</h3>
      <p>{t('assistant.conversation.detailsToConfirm', { fields: response.clarification.missing_fields.map(f => t(`assistant.fields.${f}`, { defaultValue: f.replaceAll('_', ' ') })).join(', ') })}</p>
      {active && <div className="assistant-options">{response.clarification.options.map(option => <button key={option} type="button" disabled={disabled} onClick={() => answer(option)}>{optionLabel(option)}</button>)}</div>}
    </section>}
    {response.status === 'recommendations' && <AiV3RecommendationList recommendations={response.recommendations} onDetails={onDetails} detailsDisabled={!active || disabled || !authorityActive} />}
    {'caveats' in response && response.caveats.length > 0 && <ul aria-label={t('assistant.conversation.responseCaveats')}>{response.caveats.map((c, i) => <li key={i}>{caveatText(i18n, c)}</li>)}</ul>}
    {response.status === 'no_match' && <p>{t('assistant.conversation.noMatchHint')}</p>}
  </>;
}
export function AiConversationHistory({ controller: c, onDetails, onAnswer, browseAction, onPackage }: {
  controller: AiConversationController; onDetails: (r: AiRecommendation) => void;
  onAnswer: (text: string) => void; browseAction?: ReactNode; onPackage?:(id:string)=>void;
}) {
  const { t } = useTranslation();
  const history = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  useEffect(() => { const el = history.current; if (el && followLatest.current) el.scrollTop = el.scrollHeight; }, [c.messages.length, c.phase]);
  const latest = c.messages.at(-1);
  useRecommendationExpiry(latest?.response ?? c.turn?.response);
  const replayPresent = c.messages.some(m => m.role === 'assistant' && m.turn_id === c.turn?.turn_id);
  return <section className="conversation-assistant" aria-label={t('assistant.conversation.ariaLabel')}>
    {c.freshness === 'unconfirmed' && <p role="status">{t('assistant.conversation.recoverUnconfirmed')}</p>}
    {c.conversation && !c.messages.length && c.phase === 'idle' && <p role="status">{t('assistant.conversation.emptySaved')}</p>}
    <div className="assistant-history" ref={history} role="log" aria-label={t('assistant.conversation.historyLabel')} aria-live="polite" onScroll={() => { const el = history.current; if (el) followLatest.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64; }}>
      {!c.messages.length && c.phase === 'empty' && <div className="assistant-empty"><h2>{t('assistant.conversation.emptyTitle')}</h2><p>{t('assistant.conversation.emptyBody')}</p></div>}
      {c.messages.map(m => <article className={`assistant-bubble assistant-bubble--${m.role}`} key={m.id} aria-label={m.role === 'user' ? t('assistant.conversation.userMessage') : t('assistant.conversation.assistantMessage')}>
        <strong>{m.role === 'user' ? t('assistant.conversation.you') : t('assistant.conversation.assistantName')}</strong>
        {m.response && m.id !== latest?.id && <small className="assistant-history-label">{t('assistant.conversation.earlierResponse')}</small>}
        {m.role === 'user' ? <><p>{m.text}</p>{m.status === 'failed' || m.status === 'interrupted' ? <small>{t('assistant.conversation.turnIncomplete')}</small> : null}</> : m.response ? <AssistantResponse response={m.response} active={m.id === latest?.id && latest.role === 'assistant'} authorityActive={canUseAiRecommendation(c.conversation, m.response)||canUsePricingContext(c.conversation, m.response)} packageChoiceActive={canSelectPricingPackage(c.conversation,m.response)} disabled={!c.canSend} answer={onAnswer} onDetails={onDetails} onPackage={onPackage} /> : null}
      </article>)}
      {c.turn?.response && !replayPresent && !['sending', 'loading'].includes(c.phase) && <article className="assistant-bubble assistant-bubble--assistant"><strong>{t('assistant.conversation.assistantName')}</strong><AssistantResponse response={c.turn.response} active authorityActive={canUseAiRecommendation(c.conversation, c.turn.response)||canUsePricingContext(c.conversation, c.turn.response)} packageChoiceActive={canSelectPricingPackage(c.conversation,c.turn.response)} disabled={!c.canSend} answer={onAnswer} onDetails={onDetails} onPackage={onPackage}/></article>}
      {['loading', 'sending', 'processing'].includes(c.phase) && <p role="status">{c.phase === 'loading' ? t('assistant.conversation.loadingSaved') : c.phase === 'sending' ? t('assistant.conversation.sending') : t('assistant.conversation.processing')}</p>}
    </div>
    {c.notice && <div className="assistant-notice" role="alert"><p>{userMessageText(c.notice)}</p></div>}
    {c.nextCursor && <button type="button" disabled={!c.canSend && ['loading','sending','processing'].includes(c.phase)} onClick={() => void c.loadMore()}>{t('assistant.conversation.loadMoreSaved')}</button>}
    <div className="assistant-recovery">
      {(c.conversation || c.recoveryAvailable) && <button type="button" disabled={['loading', 'sending', 'processing'].includes(c.phase)} onClick={() => void c.reload()}>{t('assistant.conversation.reload')}</button>}
      {c.canRetry && <button type="button" onClick={() => void c.retry()}>{t('assistant.conversation.retry')}</button>}
      {browseAction ?? <Link to="/customer/search">{t('assistant.conversation.browse')}</Link>}
    </div>
    {c.conversation?.task_state.problem_description && <p className="assistant-task-summary">{t('assistant.conversation.currentRequest', { description: c.conversation.task_state.problem_description })}</p>}
    {c.phase === 'uncertain' && !c.conversation && <p role="status">{t('assistant.conversation.unknownId')}</p>}
  </section>;
}
