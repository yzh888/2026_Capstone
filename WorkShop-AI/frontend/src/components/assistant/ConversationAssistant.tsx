import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { AiConversationController } from '../../hooks/useAiConversation';
import type { AiContext, AiRecommendation, PublicResponse, TaskField } from '../../types/aiV3';
import type { SearchLocation } from '../../types/api';
import { LocationAutocomplete } from '../search/LocationAutocomplete';
import { AiV3RecommendationList } from './AiV3RecommendationCard';
import { assistantSchedule } from '../../utils/assistantSchedule';
import { providerTimezoneOptions } from '../../utils/timezone';
import { useTranslation } from 'react-i18next';
import { userMessageText, type UserMessage } from '../../utils/errors';

function AssistantResponse({ response, active, disabled, answer, onDetails }: { response: PublicResponse; active: boolean; disabled: boolean; answer: (text: string) => void; onDetails: (r: AiRecommendation) => void }) {
  const { t } = useTranslation();
  const fieldName = (field: TaskField) => t(`assistant.fields.${field}`, { defaultValue: field.replaceAll('_', ' ') });
  return <>
    <p>{response.message}</p>
    {response.status === 'clarification' && response.clarification && <section className="assistant-clarification" aria-label={t('assistant.conversation.clarification')}>
      <h3>{response.clarification.question}</h3>
      <p>{t('assistant.conversation.detailsToConfirm', { fields: response.clarification.missing_fields.map(fieldName).join(', ') })}</p>
      {active && <div className="assistant-options">{response.clarification.options.map(option => <button key={option} type="button" disabled={disabled} onClick={() => answer(option)}>{option}</button>)}</div>}
    </section>}
    {response.status === 'recommendations' && <AiV3RecommendationList recommendations={response.recommendations} onDetails={onDetails} />}
    {'caveats' in response && response.caveats.length > 0 && <ul aria-label={t('assistant.conversation.responseCaveats')}>{response.caveats.map((c, i) => <li key={i}>{c.message}</li>)}</ul>}
    {response.status === 'no_match' && <p>{t('assistant.conversation.noMatchHint')}</p>}
  </>;
}
export function ConversationAssistant({ controller: c, onDetails, initialLocation = null }: { controller: AiConversationController; onDetails: (r: AiRecommendation) => void; initialLocation?: SearchLocation | null }) {
  const { t } = useTranslation();
  const history = useRef<HTMLDivElement>(null);
  const [location, setLocation] = useState(initialLocation);
  const [date, setDate] = useState(''), [start, setStart] = useState(''), [end, setEnd] = useState(''), [timezone, setTimezone] = useState('');
  const [scheduleError, setScheduleError] = useState<UserMessage | null>(null);
  const send = (text: string) => {
    if (!c.canSend) return;
    let schedule;
    try { schedule = assistantSchedule(date, start, end, timezone); }
    catch (error) { setScheduleError({ error }); return; }
    setScheduleError(null);
    const context: AiContext | null = location || schedule ? {
      ...(location ? { location: { latitude: location.latitude, longitude: location.longitude, label: location.label.slice(0, 160), precision: 'area_centre' as const } } : {}),
      ...schedule,
    } : null;
    c.setDraft(text); void c.send(text, context);
  };
  const submit = (event: FormEvent) => { event.preventDefault(); send(c.draft); };
  useEffect(() => {
    const el = history.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [c.messages.length, c.phase]);
  const latest = [...c.messages].reverse().find(m => m.role === 'assistant' && m.response);
  const replayPresent = c.messages.some(m => m.role === 'assistant' && m.turn_id === c.turn?.turn_id);
  return <section className="conversation-assistant" aria-label={t('assistant.conversation.ariaLabel')}>
    {c.freshness === 'unconfirmed' && <p role="status">{t('assistant.conversation.unconfirmed')}</p>}
    <div className="assistant-history" ref={history} role="log" aria-label={t('assistant.conversation.historyLabel')}>
      {!c.messages.length && c.phase === 'empty' && <div className="assistant-empty"><h2>{t('assistant.conversation.emptyTitle')}</h2><p>{t('assistant.conversation.emptyBody')}</p></div>}
      {c.messages.map(m => <article className={`assistant-bubble assistant-bubble--${m.role}`} key={m.id} aria-label={m.role === 'user' ? t('assistant.conversation.userMessage') : t('assistant.conversation.assistantMessage')}>
        <strong>{m.role === 'user' ? t('assistant.conversation.you') : t('assistant.conversation.assistantName')}</strong>
        {m.role === 'user' ? <><p>{m.text}</p>{m.status === 'failed' || m.status === 'interrupted' ? <small>{t('assistant.conversation.turnIncomplete')}</small> : null}</> : m.response ? <AssistantResponse response={m.response} active={m.id === latest?.id} disabled={!c.canSend} answer={send} onDetails={onDetails} /> : null}
      </article>)}
      {c.turn?.response && !replayPresent && !['sending', 'loading'].includes(c.phase) && <article className="assistant-bubble assistant-bubble--assistant"><strong>{t('assistant.conversation.assistantName')}</strong><AssistantResponse response={c.turn.response} active disabled={!c.canSend} answer={send} onDetails={onDetails} /></article>}
      {['loading', 'sending', 'processing'].includes(c.phase) && <p role="status">{c.phase === 'loading' ? t('assistant.conversation.loadingSaved') : c.phase === 'sending' ? t('assistant.conversation.sending') : t('assistant.conversation.processing')}</p>}
    </div>
    {c.notice && <div className="assistant-notice" role="alert"><p>{userMessageText(c.notice)}</p></div>}
    <div className="assistant-recovery">
      {(c.conversation || c.recoveryAvailable) && <button type="button" disabled={['loading', 'sending', 'processing'].includes(c.phase)} onClick={() => void c.reload()}>{t('assistant.conversation.reload')}</button>}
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
