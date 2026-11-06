import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import type { AiConversationController } from '../../hooks/useAiConversation';
import { providerTimezoneOptions } from '../../utils/timezone';
import { userMessageText, type UserMessage } from '../../utils/errors';
import { LocationAutocomplete } from '../search/LocationAutocomplete';
import type { useAssistantDraftContext } from './useAssistantDraftContext';
import styles from './AssistantWorkspace.module.css';
import { formatLocale } from '../../i18n';
import { pointLabel, rememberPointLabel } from '../../storage/aiRecent';

interface Props {
  controller: AiConversationController;
  blocked: boolean;
  drafts: ReturnType<typeof useAssistantDraftContext>;
  error: UserMessage | null;
  clearError(): void;
  onSubmit(event: FormEvent): void;
  /** What the latest assistant question asks for; the matching editor opens on its own. */
  asking: { location: boolean; schedule: boolean };
  /** Sends the fixed location confirmation together with the selected location (never free text). */
  sendWithLocation(): void;
  objective?: string;
  /** Open only while the user is deciding whether to replace the service objective. */
  objectivePrompt: { asked: boolean; replacement: string } | null;
  /** True before the first message: the box describes a new service need. */
  isNew: boolean;
  keepObjective(): void;
  changeObjective(): void;
  /** Optional microphone button that dictates into the message box. */
  voice?: { supported: boolean; listening: boolean; disabled: boolean; toggle(): void };
}

const iconProps = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
const PinIcon = () => <svg {...iconProps}><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z" /><circle cx="12" cy="10" r="2.5" /></svg>;
const ClockIcon = () => <svg {...iconProps}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>;
const EditIcon = () => <svg {...iconProps}><path d="M4 20h4L19 9l-4-4L4 16z" /></svg>;
const CheckIcon = () => <svg {...iconProps}><path d="m5 12 5 5 9-10" /></svg>;
const ArrowIcon = () => <svg {...iconProps}><path d="M5 12h14M13 6l6 6-6 6" /></svg>;
const MicIcon = () => <svg {...iconProps}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>;

/** Closes an open popover on a pointer press outside it and outside its own chip. */
function useOutsideDismiss(active: boolean, popover: RefObject<HTMLDivElement | null>, chip: RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    if (!active) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (popover.current?.contains(target) || chip.current?.contains(target)) return;
      close();
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [active, popover, chip, close]);
}
/** Places a popover above its chip: shifts it horizontally and points its arrow at the chip centre. */
function useAnchoredPopover(open: boolean, popover: RefObject<HTMLDivElement | null>, chip: RefObject<HTMLElement | null>, layoutKey: string) {
  useLayoutEffect(() => {
    const el = popover.current, anchor = chip.current, parent = el?.parentElement;
    if (!open || !el || !anchor || !parent) return;
    const place = () => {
      const box = parent.getBoundingClientRect(), target = anchor.getBoundingClientRect();
      const width = el.offsetWidth, centre = target.left + target.width / 2 - box.left;
      const left = Math.max(0, Math.min(centre - 34, box.width - width));
      el.style.marginLeft = `${left}px`;
      el.style.setProperty('--arrow-x', `${Math.max(16, Math.min(centre - left - 6, width - 28))}px`);
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open, popover, chip, layoutKey]);
}
/** Escape closes the popover, unless it is closing an open suggestion list first. */
function escapeCloses(close: () => void, enabled: boolean) {
  return (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape' || !enabled || (event.target as HTMLElement).getAttribute('aria-expanded') === 'true') return;
    event.preventDefault(); close();
  };
}

/** Formats a saved interval in its own service timezone; unparseable values are shown as sent. */
function savedInterval(startsAt: string, endsAt: string, timezone: string | null) {
  try {
    const options: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short', ...(timezone ? { timeZone: timezone } : {}) };
    const start = new Date(startsAt), end = new Date(endsAt);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw new Error('invalid');
    const range = new Intl.DateTimeFormat(formatLocale(), options).formatRange(start, end);
    return timezone ? `${range} (${timezone})` : range;
  } catch { return `${startsAt} – ${endsAt}${timezone ? ` (${timezone})` : ''}`; }
}

export function AssistantComposer({ controller: c, blocked, drafts: d, error, clearError, onSubmit, asking, sendWithLocation, objective, objectivePrompt, isNew, keepObjective, changeObjective, voice }: Props) {
  const { t } = useTranslation();
  const saved = c.conversation?.task_state;
  // Editors stay closed until the user chooses to change a condition or the assistant asks for it.
  const [editing, setEditing] = useState({ location: false, schedule: false });
  const showLocation = editing.location || asking.location;
  const showSchedule = editing.schedule || asking.schedule;
  const savedLocation = saved?.metadata.location;
  // A saved map point has coordinates but no place name. Show the label the user picked when it is
  // the exact same point: from the current selection, or from this device's earlier selection.
  const savedPoint = savedLocation?.source === 'user_selected_coordinates' ? savedLocation : null;
  const conversationId = c.conversation?.id;
  const selectionIsSavedPoint = Boolean(savedPoint && d.location
    && d.location.latitude === savedPoint.latitude && d.location.longitude === savedPoint.longitude && d.location.label.trim());
  useEffect(() => {
    if (conversationId && savedPoint && selectionIsSavedPoint && d.location) rememberPointLabel(conversationId, savedPoint.latitude, savedPoint.longitude, d.location.label);
  }, [conversationId, savedPoint, selectionIsSavedPoint, d.location]);
  const savedPointText = savedPoint ? selectionIsSavedPoint ? d.location!.label.trim()
    : conversationId ? pointLabel(conversationId, savedPoint.latitude, savedPoint.longitude) : null : null;
  const locationText = savedLocation ? [savedLocation.district, savedLocation.city, savedLocation.country_code].filter(Boolean).join(', ')
    || savedPointText || t('assistant.workspace.selectedPoint') : null;
  const scheduleText = saved?.starts_at && saved.ends_at ? savedInterval(saved.starts_at, saved.ends_at, saved.timezone) : null;
  const scheduleFilled = Object.values(d.schedule).some(Boolean);
  const scheduleDraft = [d.schedule.date, d.schedule.start && d.schedule.end ? `${d.schedule.start}–${d.schedule.end}` : d.schedule.start || d.schedule.end, d.schedule.timezone].filter(Boolean).join(' · ');
  const pendingLocation = d.includeLocation && d.location;
  // A selection that was admitted with a completed turn but is still not confirmed by the server.
  // It is shown as "not confirmed yet" — never as a saved location.
  const locationReceipt = d.receipts.location;
  const sentUnconfirmed = Boolean(d.location && locationReceipt && locationReceipt.version === d.versions.location
    && saved?.metadata.location_authority?.status !== 'active'
    && c.messages.some(m => m.role === 'user' && m.id === locationReceipt.turnId && m.status === 'completed'));
  const selectedLabel = d.location?.label ?? '';
  const pendingSchedule = d.includeSchedule && scheduleFilled;
  const failedDraft = (field: 'location' | 'schedule') => {
    const receipt = d.receipts[field];
    return receipt && receipt.version === d.versions[field] && c.freshness === 'confirmed'
      && c.messages.some(m => m.role === 'user' && m.id === receipt.turnId && (m.status === 'failed' || m.status === 'interrupted'));
  };
  // Location and time editors are small popovers anchored to their chips. They close on Escape,
  // on an outside click or with their close button, unless the assistant is asking for that detail.
  // A picked place also closes the location popover.
  const locationButton = useRef<HTMLButtonElement>(null);
  const locationChip = useRef<HTMLSpanElement>(null);
  const locationPopover = useRef<HTMLDivElement>(null);
  const scheduleButton = useRef<HTMLButtonElement>(null);
  const scheduleChip = useRef<HTMLSpanElement>(null);
  const schedulePopover = useRef<HTMLDivElement>(null);
  const closeLocation = (focusChip = true) => {
    setEditing(e => ({ ...e, location: false }));
    if (focusChip) requestAnimationFrame(() => locationButton.current?.focus());
  };
  const closeSchedule = (focusChip = true) => {
    setEditing(e => ({ ...e, schedule: false }));
    if (focusChip) requestAnimationFrame(() => scheduleButton.current?.focus());
  };
  const dismissLocation = useRef(() => setEditing(e => ({ ...e, location: false }))).current;
  const dismissSchedule = useRef(() => setEditing(e => ({ ...e, schedule: false }))).current;
  useOutsideDismiss(editing.location && !asking.location, locationPopover, locationButton, dismissLocation);
  useOutsideDismiss(editing.schedule && !asking.schedule, schedulePopover, scheduleButton, dismissSchedule);
  // Chip widths change with their text, so the popovers are re-anchored when it changes.
  const chipLayout = [locationText, scheduleText, sentUnconfirmed, Boolean(pendingLocation), pendingSchedule].join('|');
  useAnchoredPopover(showLocation, locationPopover, locationChip, chipLayout);
  useAnchoredPopover(showSchedule, schedulePopover, scheduleChip, chipLayout);
  const replacement = objectivePrompt?.replacement ?? '';
  const sendDisabled = !c.draft.trim() || Boolean(objectivePrompt);
  // The message box grows with its content up to a few lines, then scrolls.
  const input = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [c.draft]);
  const replacementInvalid = !replacement || replacement.length > 500 || replacement === objective;
  return <form className={`assistant-composer ${styles.composer}`} onSubmit={onSubmit}>
    <fieldset disabled={!c.canSend || blocked || c.freshness !== 'confirmed'}>
      <legend className={styles.visuallyHidden}>{t('assistant.workspace.reply')}</legend>
      {objective && objectivePrompt && <section role="region" aria-label={t('assistant.workspace.confirmObjective')} className={`${styles.objective} ${styles.confirmation}`}>
        {/* When the assistant asked, its bubble already shows the question. */}
        {!objectivePrompt.asked && <p><strong>{t('assistant.workspace.changeQuestion')}</strong></p>}
        <p>{t('assistant.workspace.currentObjective', { description: objective })}</p>
        {replacement ? <p>{t('assistant.workspace.newObjective', { replacement })}</p> : <p className={styles.hint}>{t('assistant.workspace.typeReplacement')}</p>}
        {replacement.length > 500 && <p className={styles.hint}>{t('assistant.workspace.replacementTooLong')}</p>}
        <div className={styles.actions}>
          <button type="button" onClick={keepObjective}>{t('assistant.workspace.keepObjective')}</button>
          <button type="button" disabled={replacementInvalid} onClick={changeObjective}>{t('assistant.workspace.changeObjective')}</button>
        </div>
      </section>}
      {showLocation && <div id="assistant-location-editor" ref={locationPopover} className={styles.popover} role="group" aria-labelledby="assistant-location-title"
        onKeyDown={escapeCloses(() => closeLocation(), !asking.location)}>
        <div className={styles.popoverHeader}>
          <PinIcon /><label id="assistant-location-title" htmlFor="assistant-location">{t('assistant.workspace.serviceArea')}</label>
          {!asking.location && <button type="button" className={styles.popoverClose} aria-label={t('assistant.workspace.closeLocation')} title={t('assistant.workspace.closeLocation')} onClick={() => closeLocation()}>×</button>}
        </div>
        <div className={styles.locationField}>
          <PinIcon />
          <LocationAutocomplete id="assistant-location" ariaLabel={t('assistant.conversation.locationAria')} value={d.location}
            onChange={value => { d.editLocation(value); clearError(); if (value && !asking.location) closeLocation(); }} />
        </div>
        <p className={styles.popoverHint}>{t('assistant.workspace.areaHint')}</p>
        {asking.location && sentUnconfirmed && <p className={styles.popoverWarning} role="status">{t('assistant.workspace.locationNotConfirmed', { location: selectedLabel })}</p>}
        {!asking.location && pendingLocation && <p className={styles.popoverStatus}><CheckIcon />{t('assistant.workspace.willSendStatus')}</p>}
        {!asking.location && d.location && !d.includeLocation && <button type="button" className={styles.linkButton} onClick={() => d.toggleLocation(true)}>{t('assistant.workspace.includeLocation')}</button>}
        {asking.location && d.location && <button type="button" className={`${styles.primaryAction} ${styles.popoverPrimary}`} onClick={sendWithLocation}>{t('assistant.workspace.useLocation', { location: selectedLabel })}<ArrowIcon /></button>}
      </div>}
      {showSchedule && <div id="assistant-schedule-editor" ref={schedulePopover} className={styles.popover} role="group" aria-labelledby="assistant-schedule-title"
        onKeyDown={escapeCloses(() => closeSchedule(), !asking.schedule)}>
        <div className={styles.popoverHeader}>
          <ClockIcon /><span id="assistant-schedule-title" className={styles.popoverTitle}>{t('assistant.workspace.preferredTime')}</span>
          {!asking.schedule && <button type="button" className={styles.popoverClose} aria-label={t('assistant.workspace.closeSchedule')} title={t('assistant.workspace.closeSchedule')} onClick={() => closeSchedule()}>×</button>}
        </div>
        <div className={styles.popoverFields}>
          <label className={styles.wide} htmlFor="assistant-date">{t('assistant.conversation.date')}<input id="assistant-date" type="date" value={d.schedule.date} onChange={e => { d.editSchedule('date', e.target.value); clearError(); }} /></label>
          <label htmlFor="assistant-start">{t('assistant.conversation.start')}<input id="assistant-start" type="time" value={d.schedule.start} onChange={e => { d.editSchedule('start', e.target.value); clearError(); }} /></label>
          <label htmlFor="assistant-end">{t('assistant.conversation.end')}<input id="assistant-end" type="time" value={d.schedule.end} onChange={e => { d.editSchedule('end', e.target.value); clearError(); }} /></label>
          <label className={styles.wide} htmlFor="assistant-timezone">{t('assistant.conversation.timezone')}<select id="assistant-timezone" value={d.schedule.timezone} onChange={e => { d.editSchedule('timezone', e.target.value); clearError(); }}>
            <option value="">{t('assistant.conversation.chooseTimezone')}</option>
            {[...new Set(['UTC', ...providerTimezoneOptions])].map(zone => <option key={zone} value={zone}>{zone}</option>)}
          </select></label>
        </div>
        <p className={styles.popoverHint}>{t('assistant.workspace.scheduleHintShort')}</p>
        {pendingSchedule && <p className={styles.popoverStatus}><CheckIcon />{t('assistant.workspace.willSendStatus')}</p>}
        {scheduleFilled && !d.includeSchedule && <button type="button" className={styles.linkButton} onClick={() => d.toggleSchedule(true)}>{t('assistant.workspace.includeSchedule')}</button>}
      </div>}
      {(failedDraft('location') || failedDraft('schedule')) && <div role="status" className={styles.hint}>
        <p>{t('assistant.workspace.failedDraft')}</p>
        <div className={styles.actions}>
          {failedDraft('location') && !d.includeLocation && <button type="button" onClick={() => d.toggleLocation(true)}>{t('assistant.workspace.includeLocation')}</button>}
          {failedDraft('schedule') && !d.includeSchedule && <button type="button" onClick={() => d.toggleSchedule(true)}>{t('assistant.workspace.includeSchedule')}</button>}
        </div>
      </div>}
      <div className={styles.box}>
        {/* Saved chips show only values from the last server read; drafts appear as dashed "will be sent" chips. */}
        <div className={styles.chips}>
          <div className={styles.chipGroup} role="group" aria-label={t('assistant.workspace.savedDetails')}>
            <span ref={locationChip} className={sentUnconfirmed ? `${styles.cond} ${styles.unconfirmedChip}` : styles.cond}>
              <PinIcon /><span className={styles.visuallyHidden}>{t('assistant.workspace.summaryLocation')}: </span><span className={styles.condText}>{sentUnconfirmed
                ? t('assistant.workspace.sentNotConfirmed', { location: selectedLabel }) : locationText ?? t('assistant.workspace.notSet')}</span>
              {!asking.location && <button ref={locationButton} type="button" aria-label={locationText ? t('assistant.workspace.changeLocation') : t('assistant.workspace.addLocation')} title={locationText ? t('assistant.workspace.changeLocation') : t('assistant.workspace.addLocation')} aria-expanded={showLocation} aria-controls="assistant-location-editor" onClick={() => setEditing(e => ({ ...e, location: !e.location }))}><EditIcon /></button>}
            </span>
            <span ref={scheduleChip} className={styles.cond}>
              <ClockIcon /><span className={styles.visuallyHidden}>{t('assistant.workspace.summarySchedule')}: </span><span className={styles.condText}>{scheduleText ?? t('assistant.workspace.flexible')}</span>
              {!asking.schedule && <button ref={scheduleButton} type="button" aria-label={scheduleText ? t('assistant.workspace.changeSchedule') : t('assistant.workspace.addSchedule')} title={scheduleText ? t('assistant.workspace.changeSchedule') : t('assistant.workspace.addSchedule')} aria-expanded={showSchedule} aria-controls="assistant-schedule-editor" onClick={() => setEditing(e => ({ ...e, schedule: !e.schedule }))}><EditIcon /></button>}
            </span>
          </div>
          {(pendingLocation || pendingSchedule) && <div className={styles.chipGroup} role="group" aria-label={t('assistant.workspace.willSend')}>
            <span className={styles.chipLabel} aria-hidden="true">{t('assistant.workspace.willSendShort')}</span>
            {pendingLocation && <span className={`${styles.cond} ${styles.pendingChip}`} title={t('assistant.workspace.willSend')}>
              <PinIcon /><span className={styles.visuallyHidden}>{t('assistant.workspace.willSend')} {t('assistant.workspace.summaryLocation')}: </span><span className={styles.condText}>{d.location?.label}</span>
              <button type="button" aria-label={t('assistant.workspace.removeLocation')} title={t('assistant.workspace.removeLocation')} onClick={() => d.toggleLocation(false)}>×</button></span>}
            {pendingSchedule && <span className={`${styles.cond} ${styles.pendingChip}`} title={t('assistant.workspace.willSend')}>
              <ClockIcon /><span className={styles.visuallyHidden}>{t('assistant.workspace.willSend')} {t('assistant.workspace.summarySchedule')}: </span><span className={styles.condText}>{scheduleDraft}</span>
              <button type="button" aria-label={t('assistant.workspace.removeSchedule')} title={t('assistant.workspace.removeSchedule')} onClick={() => d.toggleSchedule(false)}>×</button></span>}
          </div>}
        </div>
        <label htmlFor="assistant-input" className={styles.visuallyHidden}>{t('assistant.conversation.input')}</label>
        <textarea id="assistant-input" className={styles.input} ref={input} rows={2} maxLength={2000} placeholder={isNew ? t('assistant.conversation.placeholderNew') : t('assistant.conversation.placeholderFollowUp')} value={c.draft} onChange={e => c.setDraft(e.target.value)}
          onKeyDown={e => {
            // Enter sends, Shift+Enter adds a line; never interrupt an IME composition.
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            if (!sendDisabled) e.currentTarget.form?.requestSubmit();
          }} />
        <div className={styles.boxFooter}>
          <small className={styles.count}>{c.draft.length > 1800 ? t('assistant.conversation.characterCount', { length: c.draft.length }) : t('assistant.conversation.enterHint')}</small>
          {voice?.supported && <button type="button" className={voice.listening ? `${styles.mic} ${styles.micOn}` : styles.mic} aria-pressed={voice.listening}
            aria-label={voice.listening ? t('assistant.voice.stop') : t('assistant.voice.start')} title={voice.listening ? t('assistant.voice.stop') : t('assistant.voice.start')}
            disabled={voice.disabled} onClick={voice.toggle}><MicIcon /></button>}
          <button type="submit" className={styles.send} disabled={sendDisabled}>{isNew ? t('assistant.conversation.findServices') : t('assistant.conversation.sendFollowUp')}<ArrowIcon /></button>
        </div>
      </div>
      {savedLocation && saved?.metadata.location_authority?.status !== 'active' && <p className={styles.hint}>{t('assistant.workspace.locationPending')}</p>}
      {error && <p role="alert" className={styles.error}>{userMessageText(error)}</p>}
    </fieldset>
  </form>;
}
