import type { FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { AiConversationController } from '../../hooks/useAiConversation';
import { providerTimezoneOptions } from '../../utils/timezone';
import { userMessageText, type UserMessage } from '../../utils/errors';
import { LocationAutocomplete } from '../search/LocationAutocomplete';
import type { useAssistantDraftContext } from './useAssistantDraftContext';
import styles from './AssistantWorkspace.module.css';

interface Props {
  controller: AiConversationController;
  blocked: boolean;
  drafts: ReturnType<typeof useAssistantDraftContext>;
  error: UserMessage | null;
  clearError(): void;
  onSubmit(event: FormEvent): void;
  objective?: string;
  confirmation: { previous: string; text: string } | null;
  review(): void;
  cancel(): void;
  confirm(): void;
}

export function AssistantComposer({ controller: c, blocked, drafts: d, error, clearError, onSubmit, objective, confirmation, review, cancel, confirm }: Props) {
  const { t } = useTranslation();
  const saved = c.conversation?.task_state;
  const failedDraft = (field: 'location' | 'schedule') => {
    const receipt = d.receipts[field];
    return receipt && receipt.version === d.versions[field] && c.freshness === 'confirmed'
      && c.messages.some(m => m.role === 'user' && m.id === receipt.turnId && (m.status === 'failed' || m.status === 'interrupted'));
  };
  return <form className={`assistant-composer ${styles.composer}`} onSubmit={onSubmit}>
    {saved && <details className={styles.saved}>
      <summary>{t('assistant.workspace.savedDetails')}</summary>
      <p>{t('assistant.workspace.savedNotice')}</p>
      <dl>
        <dt>{t('assistant.workspace.savedLocation')}</dt>
        <dd>{saved.metadata.location ? [saved.metadata.location.district, saved.metadata.location.city, saved.metadata.location.country_code].filter(Boolean).join(', ') || t('assistant.workspace.selectedPoint') : t('assistant.workspace.notSaved')}</dd>
        <dt>{t('assistant.workspace.savedSchedule')}</dt>
        <dd>{saved.starts_at && saved.ends_at ? `${saved.starts_at} – ${saved.ends_at} (${saved.timezone})` : saved.timezone ?? t('assistant.workspace.notSaved')}</dd>
      </dl>
      {saved.metadata.location_authority?.status !== 'active' && <p>{t('assistant.workspace.locationPending')}</p>}
    </details>}
    <fieldset disabled={!c.canSend || blocked || c.freshness !== 'confirmed'}>
      <legend className={styles.legend}>{t('assistant.workspace.reply')}</legend>
      <label htmlFor="assistant-input">{t('assistant.conversation.input')}</label>
      <textarea id="assistant-input" rows={3} maxLength={2000} value={c.draft} onChange={e => { c.setDraft(e.target.value); cancel(); }} />
      <small>{t('assistant.conversation.characterCount', { length: c.draft.length })}</small>
      {objective && <section className={styles.objective} aria-label={t('assistant.workspace.objective')}>
        <p>{t('assistant.workspace.currentObjective', { description: objective })}</p>
        <p>{t('assistant.workspace.objectiveHint')}</p>
        <button type="button" disabled={!c.draft.trim() || c.draft.trim().length > 500 || c.draft.trim() === objective} onClick={review}>{t('assistant.workspace.reviewObjective')}</button>
        {confirmation && <section role="region" aria-label={t('assistant.workspace.confirmObjective')} className={styles.confirmation}>
          <p>{t('assistant.workspace.replacePrompt', { previous: confirmation.previous, replacement: confirmation.text })}</p>
          <div className={styles.actions}>
            <button type="button" onClick={confirm}>{t('assistant.workspace.confirmSend')}</button>
            <button type="button" onClick={cancel}>{t('assistant.workspace.keepObjective')}</button>
          </div>
        </section>}
      </section>}
      <details className={styles.context}>
        <summary>{t('assistant.workspace.editContext')}</summary>
        <p>{t('assistant.workspace.draftNotice')}</p>
        <div className={styles.fields}>
          <label htmlFor="assistant-location">{t('assistant.conversation.location')}</label>
          <LocationAutocomplete id="assistant-location" ariaLabel={t('assistant.conversation.locationAria')} value={d.location} onChange={value => { d.editLocation(value); clearError(); cancel(); }} />
          <small>{t('assistant.conversation.locationHint')}</small>
          <label className={styles.check}><input type="checkbox" checked={d.includeLocation} disabled={!d.location} onChange={e => { d.toggleLocation(e.target.checked); cancel(); }} />{t('assistant.workspace.includeLocation')}</label>
          <div className={styles.schedule}>
            <label htmlFor="assistant-date">{t('assistant.conversation.date')}<input id="assistant-date" type="date" value={d.schedule.date} onChange={e => { d.editSchedule('date', e.target.value); clearError(); cancel(); }} /></label>
            <label htmlFor="assistant-start">{t('assistant.conversation.start')}<input id="assistant-start" type="time" value={d.schedule.start} onChange={e => { d.editSchedule('start', e.target.value); clearError(); cancel(); }} /></label>
            <label htmlFor="assistant-end">{t('assistant.conversation.end')}<input id="assistant-end" type="time" value={d.schedule.end} onChange={e => { d.editSchedule('end', e.target.value); clearError(); cancel(); }} /></label>
            <label htmlFor="assistant-timezone">{t('assistant.conversation.timezone')}<select id="assistant-timezone" value={d.schedule.timezone} onChange={e => { d.editSchedule('timezone', e.target.value); clearError(); cancel(); }}>
              <option value="">{t('assistant.conversation.chooseTimezone')}</option>
              {[...new Set(['UTC', ...providerTimezoneOptions])].map(zone => <option key={zone} value={zone}>{zone}</option>)}
            </select></label>
          </div>
          <label className={styles.check}><input type="checkbox" checked={d.includeSchedule} disabled={!Object.values(d.schedule).some(Boolean)} onChange={e => { d.toggleSchedule(e.target.checked); cancel(); }} />{t('assistant.workspace.includeSchedule')}</label>
          <small>{t('assistant.workspace.scheduleHint')}</small>
        </div>
      </details>
      {(failedDraft('location') || failedDraft('schedule')) && <p role="status">{t('assistant.workspace.failedDraft')}</p>}
      {error && <p role="alert">{userMessageText(error)}</p>}
      <button type="submit" disabled={!c.draft.trim() || Boolean(confirmation)}>{t('assistant.conversation.send')}</button>
    </fieldset>
  </form>;
}
