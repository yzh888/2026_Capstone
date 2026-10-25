import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { AiConversationController } from '../../hooks/useAiConversation';
import type { AiContext, AiRecommendation, PublicResponse, TaskField } from '../../types/aiV3';
import type { SearchLocation } from '../../types/api';
import { LocationAutocomplete } from '../search/LocationAutocomplete';
import { AiV3RecommendationList, caveatText } from './AiV3RecommendationCard';
import { clarificationOptionKeys, clarificationQuestionKeys, replyMessages } from '../../api/aiV3Protocol';
import { assistantSchedule } from '../../utils/assistantSchedule';
import { providerTimezoneOptions } from '../../utils/timezone';
import { useTranslation } from 'react-i18next';
import { userMessageText, type UserMessage } from '../../utils/errors';
import { formatLocale } from '../../i18n';

function AssistantResponse({ response, active, disabled, answer, onDetails }: { response: PublicResponse; active: boolean; disabled: boolean; answer: (text: string) => void; onDetails: (r: AiRecommendation) => void }) {
  const { t, i18n } = useTranslation();
  const fieldName = (field: TaskField) => t(`assistant.fields.${field}`, { defaultValue: field.replaceAll('_', ' ') });
  // Fixed server texts are translated by their stable values; anything unrecognised is shown as sent.
  const known = (key: string | undefined, fallback: string) => key && i18n.exists(key) ? t(key as never) as string : fallback;
  const message = known(replyMessages[response.status] === response.message ? `assistant.reply.${response.status}` : undefined, response.message);
  const question = (value: string) => known(clarificationQuestionKeys[value] && `assistant.questions.${clarificationQuestionKeys[value]}`, value);
  const optionLabel = (value: string) => known(clarificationOptionKeys[value] && `assistant.options.${clarificationOptionKeys[value]}`, value);
  return <>
    <p>{message}</p>
    {response.status === 'clarification' && response.clarification && <section className="assistant-clarification" aria-label={t('assistant.conversation.clarification')}>
      <h3>{question(response.clarification.question)}</h3>
      <p>{t('assistant.conversation.detailsToConfirm', { fields: response.clarification.missing_fields.map(fieldName).join(', ') })}</p>
      {active && <div className="assistant-options">{response.clarification.options.map(option => <button key={option} type="button" disabled={disabled} onClick={() => answer(option)}>{optionLabel(option)}</button>)}</div>}
    </section>}
    {response.status === 'recommendations' && <AiV3RecommendationList recommendations={response.recommendations} onDetails={onDetails} />}
    {'caveats' in response && response.caveats.length > 0 && <ul aria-label={t('assistant.conversation.responseCaveats')}>{response.caveats.map((c, i) => <li key={i}>{caveatText(i18n, c)}</li>)}</ul>}
    {'coverage' in response && <p>{t('assistant.conversation.coverage')} {response.coverage.search_complete ? t('assistant.conversation.coverageComplete') : t('assistant.conversation.coverageIncomplete')}</p>}
    {response.status === 'no_match' && <p>{t('assistant.conversation.noMatchHint')}</p>}
  </>;
}
export function ConversationAssistant({ controller: c, onDetails, initialLocation = null }: { controller: AiConversationController; onDetails: (r: AiRecommendation) => void; initialLocation?: SearchLocation | null }) {
  const { t } = useTranslation();
  const history = useRef<HTMLDivElement>(null);
  const followBottom = useRef(true);
  const [location, setLocation] = useState(initialLocation);
  const [date, setDate] = useState(''), [start, setStart] = useState(''), [end, setEnd] = useState(''), [timezone, setTimezone] = useState('');
  const [scheduleError, setScheduleError] = useState<UserMessage | null>(null);
  const send = (text: string) => {
    if (!c.canSend) return;
    let schedule;
    try { schedule = assistantSchedule(date, start, end, timezone, Boolean(c.conversation?.task_state.starts_at)); }
    catch (error) { setScheduleError({ error }); return; }
    setScheduleError(null);
    const context: AiContext | null = location || schedule ? {
      ...(location ? { location: { latitude: location.latitude, longitude: location.longitude, label: location.label.slice(0, 160), precision: 'area_centre' as const } } : {}),
      ...schedule,
    } : null;
    followBottom.current = true; c.setDraft(text); void c.send(text, context);
  };
  const submit = (event: FormEvent) => { event.preventDefault(); send(c.draft); };
  useEffect(() => {
    const el = history.current;
    if (el && followBottom.current) el.scrollTop = el.scrollHeight;
  }, [c.messages.length, c.phase]);
  const latest = [...c.messages].reverse().find(m => m.role === 'assistant' && m.response);
  const replayPresent = c.messages.some(m => m.role === 'assistant' && m.turn_id === c.turn?.turn_id);
  return <section className="conversation-assistant" aria-label={t('assistant.conversation.ariaLabel')}>
    <div className="assistant-history" ref={history} onScroll={event => { const el = event.currentTarget; followBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }} role="log" aria-label={t('assistant.conversation.historyLabel')}>
      {!c.messages.length && ['empty', 'idle'].includes(c.phase) && <div className="assistant-empty"><h2>{t('assistant.conversation.emptyTitle')}</h2><p>{t('assistant.conversation.emptyBody')}</p></div>}
      {c.messages.map(m => <article className={`assistant-bubble assistant-bubble--${m.role}`} key={m.id} aria-label={m.role === 'user' ? t('assistant.conversation.userMessage') : t('assistant.conversation.assistantMessage')}>
        <strong>{m.role === 'user' ? t('assistant.conversation.you') : t('assistant.conversation.assistantName')}</strong>
        {m.role === 'user' ? <><p>{m.text}</p>{m.status === 'failed' || m.status === 'interrupted' ? <small>{t('assistant.conversation.turnIncomplete')}</small> : null}</> : m.response ? <AssistantResponse response={m.response} active={m.id === latest?.id} disabled={!c.canSend} answer={c.setDraft} onDetails={onDetails} /> : null}
      </article>)}
      {c.turn?.response && !replayPresent && !['sending', 'loading'].includes(c.phase) && <article className="assistant-bubble assistant-bubble--assistant"><strong>{t('assistant.conversation.assistantName')}</strong><AssistantResponse response={c.turn.response} active disabled={!c.canSend} answer={c.setDraft} onDetails={onDetails} /></article>}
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
    <form className="assistant-composer" onSubmit={submit}>
      <fieldset disabled={!c.canSend}>
        <label htmlFor="assistant-location">{t('assistant.conversation.location')}</label>
        <LocationAutocomplete id="assistant-location" ariaLabel={t('assistant.conversation.locationAria')} value={location} onChange={setLocation} />
        <small>{t('assistant.conversation.locationHint')}</small>
        <label htmlFor="assistant-date">{t('assistant.conversation.date')}</label>
        <input id="assistant-date" type="date" value={date} onChange={e => { setDate(e.target.value); setScheduleError(null); }} />
        <label htmlFor="assistant-start">{t('assistant.conversation.start')}</label>
        <input id="assistant-start" type="time" value={start} onChange={e => { setStart(e.target.value); setScheduleError(null); }} />
        <label htmlFor="assistant-end">{t('assistant.conversation.end')}</label>
        <input id="assistant-end" type="time" value={end} onChange={e => { setEnd(e.target.value); setScheduleError(null); }} />
        <label htmlFor="assistant-timezone">{t('assistant.conversation.timezone')}</label>
        <select id="assistant-timezone" value={timezone} onChange={e => { setTimezone(e.target.value); setScheduleError(null); }}>
          <option value="">{t('assistant.conversation.chooseTimezone')}</option>
          {[...new Set(['UTC', ...providerTimezoneOptions])].map(zone => <option key={zone} value={zone}>{zone}</option>)}
        </select>
        <small>{t('assistant.conversation.timezoneHint')}</small>
        {scheduleError && <p role="alert">{userMessageText(scheduleError)}</p>}
        <label htmlFor="assistant-input">{t('assistant.conversation.input')}</label>
        <textarea id="assistant-input" rows={3} maxLength={2000} value={c.draft} onChange={e => c.setDraft(e.target.value)} />
        <small>{t('assistant.conversation.characterCount', { length: c.draft.length })}</small>
        <button type="submit" disabled={!c.canSend || !c.draft.trim()}>{t('assistant.conversation.send')}</button>
      </fieldset>
    </form>
  </section>;
}
