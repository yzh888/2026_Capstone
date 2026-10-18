import { useState, type FormEvent } from 'react';
import type { AiConversationController } from '../../hooks/useAiConversation';
import type { AiContext, AiRecommendation } from '../../types/aiV3';
import type { SearchLocation } from '../../types/api';
import { LocationAutocomplete } from '../search/LocationAutocomplete';
import { AiConversationHistory } from './AiConversationHistory';
import { assistantSchedule } from '../../utils/assistantSchedule';
import { providerTimezoneOptions } from '../../utils/timezone';

export function ConversationAssistant({ controller: c, onDetails, initialLocation = null }: { controller: AiConversationController; onDetails: (r: AiRecommendation) => void; initialLocation?: SearchLocation | null }) {
  const [location, setLocation] = useState(initialLocation);
  const [date, setDate] = useState(''), [start, setStart] = useState(''), [end, setEnd] = useState(''), [timezone, setTimezone] = useState('');
  const [scheduleError, setScheduleError] = useState('');
  const send = (text: string) => {
    if (!c.canSend) return;
    let schedule;
    try { schedule = assistantSchedule(date, start, end, timezone); }
    catch (error) { setScheduleError((error as Error).message); return; }
    setScheduleError('');
    const context: AiContext | null = location || schedule ? {
      ...(location ? { location: { latitude: location.latitude, longitude: location.longitude, label: location.label.slice(0, 160), precision: 'area_centre' as const } } : {}),
      ...schedule,
    } : null;
    c.setDraft(text); void c.send(text, context);
  };
  const submit = (event: FormEvent) => { event.preventDefault(); send(c.draft); };
  return <section className="conversation-assistant" aria-label="AI service assistant workspace">
    <AiConversationHistory controller={c} onDetails={onDetails} onAnswer={send} />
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
