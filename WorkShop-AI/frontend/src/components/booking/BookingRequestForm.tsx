import { useEffect, useState, type FormEvent } from 'react';
import type { Location } from '../../types/api';
import type { ServicePresentation } from '../../types/servicePresentation';
import type { LocationsStatus } from '../../hooks/useLocations';
import { formatMinorCurrencyExact } from '../../utils/currency';
import { formatLocationLabel } from '../../utils/location';
import { businessDate, preferenceErrors, serviceTitleError, TIME_WINDOWS, WINDOW_HINT, windowAvailable } from '../../utils/quotePreference';
import type { ServiceRequestUrgency } from '../../types/api';

export interface BookingRequestDraft {
  serviceId: string;
  providerId: string;

  preferredDate: string;
  preferredWindow: string;
  locationId: string;
  urgency: ServiceRequestUrgency;
  attachments?: File[];
}

export interface BookingRequestErrors {
  service?: string;
  preferredDate?: string;
  preferredWindow?: string;
  locationId?: string;
}

interface BookingRequestFormProps {
  service: ServicePresentation;
  locations: Location[];
  locationsStatus: LocationsStatus;
  draft: BookingRequestDraft;
  headingId: string;
  onDraftChange: (draft: BookingRequestDraft) => void;
  onBack: () => void;
  onContinue: () => void;
  submitError?: string;
}

export function validateQuoteRequestDraft(draft: BookingRequestDraft, locations: Location[], service: ServicePresentation): BookingRequestErrors {
  const errors: BookingRequestErrors = { ...preferenceErrors(draft.preferredDate, draft.preferredWindow) };
  if (draft.serviceId !== service.serviceId || draft.providerId !== service.providerId || !draft.serviceId || !draft.providerId) errors.service = 'The selected service changed. Reopen the quote request.';
  errors.service = errors.service || serviceTitleError(service.title);
  if (!errors.service) delete errors.service;
  if (!locations.some(location => location.id === draft.locationId)) errors.locationId = 'Choose a valid service location.';
  return errors;
}

export function BookingRequestForm({
  service,
  locations,
  locationsStatus,
  draft,
  headingId,
  onDraftChange,
  onBack,
  onContinue,
  submitError,
}: BookingRequestFormProps) {
  const [errors, setErrors] = useState<BookingRequestErrors>({});
  useEffect(() => {
    const revalidate = () => {
      if (document.visibilityState === 'hidden') return;
      if (draft.preferredWindow && !windowAvailable(draft.preferredDate, draft.preferredWindow)) {
        onDraftChange({ ...draft, preferredWindow: '' });
        setErrors(current => ({ ...current, preferredWindow: 'This window has already started. Choose another window.' }));
      }
    };
    window.addEventListener('focus', revalidate);
    document.addEventListener('visibilitychange', revalidate);
    revalidate();
    return () => { window.removeEventListener('focus', revalidate); document.removeEventListener('visibilitychange', revalidate); };
  }, [draft, onDraftChange]);
  const listedPrice = formatMinorCurrencyExact(service.priceMinor, service.currency);

  const update = <Key extends keyof BookingRequestDraft>(key: Key, value: BookingRequestDraft[Key]) => {
    onDraftChange({ ...draft, [key]: value });
    setErrors((current) => ({ ...current, [key]: undefined }));
  };
  const files = draft.attachments ?? [];
  const addFiles = (next: FileList | null) => {
    const accepted = new Set(['image/jpeg', 'image/png', 'image/webp', 'video/mp4']);
    const selected = Array.from(next ?? []);
    const invalid = selected.find((file) => !accepted.has(file.type) || file.size > 5 * 1024 * 1024);
    if (invalid) { setErrors((current) => ({ ...current, service: 'Attachments must be JPEG, PNG, WebP, or MP4 and no larger than 5 MiB.' })); return; }
    const unique = [...files];
    selected.forEach((file) => { if (!unique.some((item) => item.name === file.name && item.size === file.size && item.lastModified === file.lastModified)) unique.push(file); });
    if (unique.length > 10) { setErrors((current) => ({ ...current, service: 'You can attach up to 10 files.' })); return; }
    onDraftChange({ ...draft, attachments: unique }); setErrors((current) => ({ ...current, service: undefined }));
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextErrors = validateQuoteRequestDraft(draft, locations, service);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length === 0) onContinue();
  };

  return <form className="booking-request-form" onSubmit={submit} noValidate>
    <div className="booking-request-scroll">
      <header className="booking-request-header">
        <button className="booking-request-back" type="button" onClick={onBack}><span aria-hidden="true">←</span> Back to service details</button>
        <p className="search-eyebrow">Quote request</p>
        <h2 id={headingId} data-service-modal-step-heading tabIndex={-1}>Request a quote</h2>
        <p>Share the job details so providers can prepare a quote.</p>
        {/* request be visible to other eligible providers. */}
      </header>

      <section className="booking-request-summary" aria-label="Selected service">
        <div>
          <span>{service.categoryName}</span>
          <h3>{service.title}</h3>
          <p>{service.businessName}</p>
          <div className="booking-request-summary-meta">
            {service.ratingCount > 0 && service.ratingAverage != null ? <span><span aria-hidden="true">★</span> {service.ratingAverage.toFixed(1)} ({service.ratingCount})</span> : <span>{service.ratingCount === 0 ? 'No ratings yet' : 'Rating unavailable'}</span>}
            {service.verificationStatus === 'verified' ? <span><span aria-hidden="true">✓</span> Verified</span> : null}
          </div>
        </div>
        <div className="booking-request-listed-price"><span>Listed price</span><strong>{listedPrice}{service.referencePrice ? ' reference price — request a quote' : ''}</strong></div>
      </section>
      {submitError ? <p role="alert" className="booking-request-error">{submitError}</p> : null}
      {errors.service ? <p className="booking-request-error booking-request-service-error" role="alert">{errors.service}</p> : null}

      <section className="booking-request-section" aria-labelledby="booking-preferences-heading">
        <div className="booking-request-section-heading">
          <span>01</span>
          <div><h3 id="booking-preferences-heading">When would you prefer the service?</h3><p>Your provider will confirm the final schedule later.</p></div>
        </div>
        <div className="booking-request-field-grid quote-preferred-date">
          <label className="booking-request-field" htmlFor="booking-preferred-date">
            <span>Preferred date</span>
            <input
              id="booking-preferred-date"
              type="date"
              min={businessDate()}
              value={draft.preferredDate}
              onChange={(event) => {
                const preferredDate = event.target.value;
                onDraftChange({
                  ...draft,
                  preferredDate,
                  preferredWindow: windowAvailable(preferredDate, draft.preferredWindow) ? draft.preferredWindow : '',
                });
                setErrors(current => ({ ...current, preferredDate: undefined, preferredWindow: undefined }));
              }}
              aria-invalid={Boolean(errors.preferredDate)}
              aria-describedby={errors.preferredDate ? 'booking-preferred-date-error' : undefined}
            />
            {errors.preferredDate ? <small className="booking-request-error" id="booking-preferred-date-error">{errors.preferredDate}</small> : null}
          </label>

        </div>
        <fieldset className="booking-request-field quote-time-windows" disabled={!draft.preferredDate} aria-describedby="quote-window-hint quote-window-error" aria-invalid={Boolean(errors.preferredWindow)}>
          <legend>Preferred time window</legend>
          <p id="quote-window-hint" className="booking-request-hint">{draft.preferredDate ? WINDOW_HINT : `Choose a preferred date first. ${WINDOW_HINT}`} All times are in Australia/Sydney.</p>
          {TIME_WINDOWS.map(option => <label key={option.value} className="quote-window-option">
            <input type="radio" name="preferredWindow" value={option.value} checked={draft.preferredWindow === option.value} disabled={!windowAvailable(draft.preferredDate, option.value)} onChange={() => update('preferredWindow', option.value)} />
            <span>{option.label}{draft.preferredDate && !windowAvailable(draft.preferredDate, option.value) ? ' (unavailable)' : ''}</span>
          </label>)}
          <small id="quote-window-error" className="booking-request-error" role="alert">{errors.preferredWindow}</small>
        </fieldset>
      </section>

      <section className="booking-request-section" aria-labelledby="booking-location-heading">
        <div className="booking-request-section-heading">
          <span>02</span>
          <div><h3 id="booking-location-heading">Choose where the service is needed.</h3></div>
        </div>
        <label className="booking-request-field" htmlFor="booking-location">
          <span>Service location</span>
          <select
            aria-label="Service location"
            id="booking-location"
            value={draft.locationId}
            disabled={locationsStatus === 'loading' || locationsStatus === 'error' || locations.length === 0}
            onChange={(event) => update('locationId', event.target.value)}
            aria-invalid={Boolean(errors.locationId)}
            aria-describedby={errors.locationId ? 'booking-location-error' : 'booking-location-hint'}
          >
            <option value="">
              {locationsStatus === 'loading'
                ? 'Loading locations...'
                : locationsStatus === 'error'
                  ? 'Locations unavailable'
                  : locations.length === 0
                    ? 'No locations available'
                    : 'Choose a service location'}
            </option>
            {locations.map((location) => <option value={location.id} key={location.id}>{formatLocationLabel(location)}</option>)}
          </select>
          <small className="booking-request-hint" id="booking-location-hint">This location will be included in the quote request.</small>
          {locationsStatus === 'error' ? <small className="booking-request-error">We couldn't load service locations. Close and try again later.</small> : null}
          {errors.locationId ? <small className="booking-request-error" id="booking-location-error">{errors.locationId}</small> : null}
        </label>
      </section>
      <section className="booking-request-section" aria-label="Site photos or video">
        <div className="booking-request-section-heading"><span>03</span><div><h3>Site photos or video</h3><p>Optional. JPEG, PNG, WebP or MP4, up to 5 MiB each.</p></div></div>
        <input aria-label="Choose site photos or video" type="file" accept="image/jpeg,image/png,image/webp,video/mp4" multiple onChange={(event) => { addFiles(event.target.files); event.currentTarget.value = ''; }} />
        {files.length ? <ul>{files.map((file, index) => <li key={`${file.name}-${file.lastModified}`}>{file.type.startsWith('image/') ? <img alt="Selected site" src={URL.createObjectURL(file)} style={{ width: 64, height: 48, objectFit: 'cover' }} /> : <span>Video</span>} {file.name} · {(file.size / 1024 / 1024).toFixed(1)} MiB <button type="button" onClick={() => onDraftChange({ ...draft, attachments: files.filter((_, itemIndex) => itemIndex !== index) })}>Remove</button></li>)}</ul> : null}
      </section>

      <section className="booking-request-section" aria-labelledby="booking-urgency-heading">
        <div className="booking-request-section-heading">
          <span>04</span>
          <div><h3 id="booking-urgency-heading">How urgent is the request?</h3><p>This helps providers understand your preferred response time.</p></div>
        </div>
        <label className="booking-request-field" htmlFor="booking-urgency">
          <span>Urgency</span>
          <select id="booking-urgency" value={draft.urgency} onChange={(event) => update('urgency', event.target.value as ServiceRequestUrgency)}>
            <option value="low">Low</option>
            <option value="normal">Normal</option>
            <option value="high">High</option>
            <option value="emergency">Emergency</option>
          </select>
        </label>
      </section>

    </div>

    <footer className="booking-request-actions">
      <button className="booking-request-secondary" type="button" onClick={onBack}>Back</button>
      <button className="booking-request-continue" type="submit">Continue to Review</button>
    </footer>
  </form>;
}
