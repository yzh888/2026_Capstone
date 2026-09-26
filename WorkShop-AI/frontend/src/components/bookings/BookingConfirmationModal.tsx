import { useId, type FormEvent, type ReactNode } from 'react';
import { Modal } from '../Modal';
import type { Location } from '../../types/api';
import { inputTimezone } from '../../utils/booking';
import { formatLocationLabel } from '../../utils/location';
export interface BookingDraft { userId: string; quoteId: string; start: string; end: string; locationId: string }
export function BookingConfirmationModal({ busy, onClose, canSubmit, unresolved, onSubmit, children, start, end, locationId, setStart, setEnd, setLocationId, locations, fieldErrors }: {
  busy: boolean; onClose: () => void; canSubmit: boolean; unresolved: boolean; onSubmit: (event: FormEvent) => void; children: ReactNode;
  start: string; end: string; locationId: string; setStart: (value: string) => void; setEnd: (value: string) => void; setLocationId: (value: string) => void; locations: Location[]; fieldErrors: Record<string, string>;
}) {
  const id = useId();
  return <Modal title="Review your booking" description="Review the details and submit your booking." busy={busy} onClose={onClose} footer={<><button className="secondary-action" type="button" onClick={onClose} disabled={busy}>Cancel</button>{canSubmit && <button className="primary-action" form={id} type="submit" disabled={busy || unresolved}>{busy ? 'Submitting…' : 'Submit Booking'}</button>}</>}>
    {children}
    {canSubmit && <form id={id} className="booking-form booking-modal-form" onSubmit={onSubmit} noValidate>
      <label htmlFor={`${id}-location`}>Service location</label><select id={`${id}-location`} value={locationId} disabled={busy} onChange={e => setLocationId(e.target.value)} aria-invalid={!!fieldErrors.location} aria-describedby={fieldErrors.location ? `${id}-location-error` : undefined}><option value="">Choose a location</option>{locations.map(l => <option key={l.id} value={l.id}>{formatLocationLabel(l)}</option>)}</select>
      {fieldErrors.location && <span id={`${id}-location-error`} className="booking-field-error" role="alert">{fieldErrors.location}</span>}
      <div className="booking-time-fields">{(['start', 'end'] as const).map(field => <div key={field}><label htmlFor={`${id}-${field}`}>{field === 'start' ? 'Start time' : 'End time'}</label><input id={`${id}-${field}`} type="datetime-local" value={field === 'start' ? start : end} onChange={e => (field === 'start' ? setStart : setEnd)(e.target.value)} disabled={busy} required aria-invalid={!!fieldErrors[field]} aria-describedby={fieldErrors[field] ? `${id}-${field}-error` : undefined} />{fieldErrors[field] && <span id={`${id}-${field}-error`} className="booking-field-error" role="alert">{fieldErrors[field]}</span>}</div>)}</div>
      <p className="booking-muted">Times shown in your device time zone: {inputTimezone}</p>
      <p className="booking-pending-note">After submitting, your booking will await provider confirmation.</p>
      <p className="booking-muted">Availability is checked at submission and confirmation. Live availability calendar · Coming soon.</p>
    </form>}
  </Modal>;
}
