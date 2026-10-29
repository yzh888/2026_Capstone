import { useEffect, useId, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal } from '../Modal';
import type { Location } from '../../types/api';
import { inputTimezone } from '../../utils/booking';
import { formatLocationLabel } from '../../utils/location';
import { userMessageText, type UserMessage } from '../../utils/errors';
export interface BookingDraft { userId: string; quoteId: string; start: string; end: string; locationId: string }
export function BookingConfirmationModal({ busy, onClose, canSubmit, unresolved, onSubmit, children, start, end, locationId, setStart, setEnd, setLocationId, locations, fieldErrors, timeLocked = false }: {
  busy: boolean; onClose: () => void; canSubmit: boolean; unresolved: boolean; onSubmit: (event: FormEvent) => void; children: ReactNode;
  start: string; end: string; locationId: string; setStart: (value: string) => void; setEnd: (value: string) => void; setLocationId: (value: string) => void; locations: Location[]; fieldErrors: Record<string, UserMessage>;
  timeLocked?: boolean;
}) {
  const { t } = useTranslation();
  const id = useId();
  useEffect(() => {
    const field = (['location', 'start', 'end'] as const).find(name => fieldErrors[name]);
    if (field) document.getElementById(`${id}-${field}`)?.focus();
  }, [fieldErrors, id]);
  return <Modal title={t('bookings.confirmModal.title')} description={t('bookings.confirmModal.description')} busy={busy} onClose={onClose} footer={<><button className="secondary-action" type="button" onClick={onClose} disabled={busy}>{t('bookings.confirmModal.cancel')}</button>{canSubmit && <button className="primary-action" form={id} type="submit" disabled={busy || unresolved}>{busy ? t('bookings.confirmModal.submitting') : t('bookings.confirmModal.submit')}</button>}</>}>
    {children}
    {canSubmit && <form id={id} className="booking-form booking-modal-form" onSubmit={onSubmit} noValidate>
      <label htmlFor={`${id}-location`}>{t('bookings.confirmModal.location')}</label><select id={`${id}-location`} value={locationId} disabled={busy} onChange={e => setLocationId(e.target.value)} aria-invalid={!!fieldErrors.location} aria-describedby={fieldErrors.location ? `${id}-location-error` : undefined}><option value="">{t('bookings.confirmModal.chooseLocation')}</option>{locations.map(l => <option key={l.id} value={l.id}>{formatLocationLabel(l)}</option>)}</select>
      {fieldErrors.location && <span id={`${id}-location-error`} className="booking-field-error" role="alert">{userMessageText(fieldErrors.location)}</span>}
      <div className="booking-time-fields">{(['start', 'end'] as const).map(field => <div key={field}><label htmlFor={`${id}-${field}`}>{field === 'start' ? t('bookings.confirmModal.startTime') : t('bookings.confirmModal.endTime')}</label><input id={`${id}-${field}`} type="datetime-local" step={timeLocked ? 'any' : undefined} value={field === 'start' ? start : end} onChange={e => (field === 'start' ? setStart : setEnd)(e.target.value)} disabled={busy || timeLocked} required aria-invalid={!!fieldErrors[field]} aria-describedby={fieldErrors[field] ? `${id}-${field}-error` : undefined} />{fieldErrors[field] && <span id={`${id}-${field}-error`} className="booking-field-error" role="alert">{userMessageText(fieldErrors[field])}</span>}</div>)}</div>
      {timeLocked && <p className="booking-muted">{t('bookings.confirmModal.lockedTimeNote')}</p>}
      <p className="booking-muted">{t('bookings.confirmModal.timeZone', { timeZone: inputTimezone })}</p>
      <p className="booking-pending-note">{t('bookings.confirmModal.pendingNote')}</p>
      <p className="booking-muted">{t('bookings.confirmModal.availabilityNote')}</p>
    </form>}
  </Modal>;
}
