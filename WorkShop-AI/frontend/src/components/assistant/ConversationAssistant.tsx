import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { AiConversationController } from '../../hooks/useAiConversation';
import type { AiContext, AiRecommendation, PublicResponse, TaskField } from '../../types/aiV3';
import type { SearchLocation } from '../../types/api';
import { LocationAutocomplete } from '../search/LocationAutocomplete';
import { AiV3RecommendationList } from './AiV3RecommendationCard';
import { assistantSchedule } from '../../utils/assistantSchedule';
import { providerTimezoneOptions } from '../../utils/timezone';

const fieldNames: Partial<Record<TaskField, string>> = { category_ids: 'Service type', problem_description: 'Job details', location_ref: 'Location', starts_at: 'Start time', ends_at: 'End time', budget_min_minor: 'Minimum budget', budget_max_minor: 'Maximum budget', currency: 'Currency', timezone: 'Timezone', needs: 'Requirements', urgency: 'Urgency', verified_only: 'Verification preference', require_schedule_overlap: 'Schedule preference' };
function AssistantResponse({ response, active, disabled, answer, onDetails }: { response: PublicResponse; active: boolean; disabled: boolean; answer: (text: string) => void; onDetails: (r: AiRecommendation) => void }) {
  return <>
    <p>{response.message}</p>
    {response.status === 'clarification' && response.clarification && <section className="assistant-clarification" aria-label="Clarification question">
      <h3>{response.clarification.question}</h3>
      <p>Details to confirm: {response.clarification.missing_fields.map(f => fieldNames[f] ?? f.replaceAll('_', ' ')).join(', ')}</p>
      {active && <div className="assistant-options">{response.clarification.options.map(option => <button key={option} type="button" disabled={disabled} onClick={() => answer(option)}>{option}</button>)}</div>}
    </section>}
    {response.status === 'recommendations' && <AiV3RecommendationList recommendations={response.recommendations} onDetails={onDetails} />}
    {'caveats' in response && response.caveats.length > 0 && <ul aria-label="Response caveats">{response.caveats.map((c, i) => <li key={i}>{c.message}</li>)}</ul>}
    {'coverage' in response && <p>Results cover an eligible database subset. {response.coverage.search_complete ? 'This search completed.' : 'Candidate coverage is incomplete.'}</p>}
    {response.status === 'no_match' && <p>You can continue this conversation to adjust your requirements or location.</p>}
  </>;
}
export function ConversationAssistant({ controller: c, onDetails, initialLocation = null }: { controller: AiConversationController; onDetails: (r: AiRecommendation) => void; initialLocation?: SearchLocation | null }) {
  const history = useRef<HTMLDivElement>(null);
  const followBottom = useRef(true);
  const [location, setLocation] = useState(initialLocation);
  const [date, setDate] = useState(''), [start, setStart] = useState(''), [end, setEnd] = useState(''), [timezone, setTimezone] = useState('');
  const [scheduleError, setScheduleError] = useState('');
  const send = (text: string) => {
    if (!c.canSend) return;
    let schedule;
    try { schedule = assistantSchedule(date, start, end, timezone, Boolean(c.conversation?.task_state.starts_at)); }
    catch (error) { setScheduleError((error as Error).message); return; }
    setScheduleError('');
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
  return <section className="conversation-assistant" aria-label="AI service assistant">
    <div className="assistant-history" ref={history} onScroll={event => { const el = event.currentTarget; followBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }} role="log" aria-label="AI conversation">
      {!c.messages.length && ['empty', 'idle'].includes(c.phase) && <div className="assistant-empty"><h2>What can we help you with?</h2><p>Describe your service need. I can ask follow-up questions and show grounded listing options.</p></div>}
      {c.messages.map(m => <article className={`assistant-bubble assistant-bubble--${m.role}`} key={m.id} aria-label={m.role === 'user' ? 'Your message' : 'Assistant response'}>
        <strong>{m.role === 'user' ? 'You' : 'AI Assistant'}</strong>
        {m.role === 'user' ? <><p>{m.text}</p>{m.status === 'failed' || m.status === 'interrupted' ? <small>This turn did not complete.</small> : null}</> : m.response ? <AssistantResponse response={m.response} active={m.id === latest?.id} disabled={!c.canSend} answer={c.setDraft} onDetails={onDetails} /> : null}
      </article>)}
      {c.turn?.response && !replayPresent && !['sending', 'loading'].includes(c.phase) && <article className="assistant-bubble assistant-bubble--assistant"><strong>AI Assistant</strong><AssistantResponse response={c.turn.response} active disabled={!c.canSend} answer={c.setDraft} onDetails={onDetails} /></article>}
      {['loading', 'sending', 'processing'].includes(c.phase) && <p role="status">{c.phase === 'loading' ? 'Loading saved conversation…' : c.phase === 'sending' ? 'Sending your request…' : 'Your AI turn is processing…'}</p>}
    </div>
    {c.nextCursor && <button type="button" disabled={["loading", "sending", "processing"].includes(c.phase) || c.cooldownUntil > Date.now()} onClick={() => void c.loadMore()}>Load next messages</button>}
    {c.nextCursor && <p role="status">More saved messages are available. Load them before continuing this conversation.</p>}
    {c.cooldownUntil > Date.now() && <p role="status">Request limit reached. Please wait until {new Date(c.cooldownUntil).toLocaleTimeString()} before retrying.</p>}
    {c.notice && <div className="assistant-notice" role="alert"><p>{c.notice}</p></div>}
    <div className="assistant-recovery">
      {(c.conversation || c.recoveryAvailable) && <button type="button" disabled={['loading', 'sending', 'processing'].includes(c.phase) || c.cooldownUntil > Date.now()} onClick={() => void c.reload()}>Reload saved conversation</button>}
      {c.canRetry && <button type="button" onClick={() => void c.retry()}>Retry same request</button>}
      <Link to="/customer/search">Browse services manually</Link>
    </div>
    {c.conversation?.task_state.problem_description && <p className="assistant-task-summary">Current request: {c.conversation.task_state.problem_description}</p>}
    <form className="assistant-composer" onSubmit={submit}>
      <fieldset disabled={!c.canSend}>
        <label htmlFor="assistant-location">Service location (optional)</label>
        <LocationAutocomplete id="assistant-location" ariaLabel="Assistant service location" value={location} onChange={setLocation} />
        <small>Selected search locations use approximate area-centre precision.</small>
        <label htmlFor="assistant-date">Requested date (optional)</label>
        <input id="assistant-date" type="date" value={date} onChange={e => { setDate(e.target.value); setScheduleError(''); }} />
        <label htmlFor="assistant-start">Requested start time</label>
        <input id="assistant-start" type="time" value={start} onChange={e => { setStart(e.target.value); setScheduleError(''); }} />
        <label htmlFor="assistant-end">Requested end time</label>
        <input id="assistant-end" type="time" value={end} onChange={e => { setEnd(e.target.value); setScheduleError(''); }} />
        <label htmlFor="assistant-timezone">Service timezone</label>
        <select id="assistant-timezone" value={timezone} onChange={e => { setTimezone(e.target.value); setScheduleError(''); }}>
          <option value="">Choose a timezone</option>
          {[...new Set(['UTC', ...providerTimezoneOptions])].map(zone => <option key={zone} value={zone}>{zone}</option>)}
        </select>
        <small>Confirm the service timezone. The date and times accompany your next message.</small>
        {scheduleError && <p role="alert">{scheduleError}</p>}
        <label htmlFor="assistant-input">Your service request or reply</label>
        <textarea id="assistant-input" rows={3} maxLength={2000} value={c.draft} onChange={e => c.setDraft(e.target.value)} />
        <small>{c.draft.length} / 2,000</small>
        <button type="submit" disabled={!c.canSend || !c.draft.trim()}>Send to AI</button>
      </fieldset>
    </form>
  </section>;
}
