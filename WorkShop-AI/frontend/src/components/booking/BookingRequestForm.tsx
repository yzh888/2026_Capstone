import { useState, type FormEvent } from 'react';
import type { Location } from '../../types/api';
import type { ServicePresentation } from '../../types/servicePresentation';
import type { LocationsStatus } from '../../hooks/useLocations';
import { formatMinorCurrency, formatMinorCurrencyExact } from '../../utils/currency';
import { formatLocationLabel } from '../../utils/location';
import { currencyFractionDigits, localDateTimeToIso, majorToMinorUnits } from '../../utils/quoteRequest';
import type { ServiceRequestUrgency } from '../../types/api';

export interface BookingRequestDraft {
  serviceId: string;
  providerId: string;

  rawQuery: string;
  preferredDate: string;
  preferredStartTime: string;
  preferredEndTime: string;
  locationId: string;
  description: string;
  urgency: ServiceRequestUrgency;

  budgetMin: string;
  budgetMax: string;
  attachments?: File[];
}

export interface BookingRequestErrors {
  service?: string;
  rawQuery?: string;
  preferredDate?: string;
  preferredStartTime?: string;
  preferredEndTime?: string;
  locationId?: string;
  description?: string;
  budgetMin?: string;
  budgetMax?: string;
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
}

function localDateValue(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function validateQuoteRequestDraft(
  draft: BookingRequestDraft,
  locations: Location[],
  currency = 'TRY',
): BookingRequestErrors {
  const errors: BookingRequestErrors = {};

  if (!draft.serviceId || !draft.providerId) {
    errors.service =
      'This service is missing information required to continue.';
  }

  if (!draft.rawQuery.trim()) {
    errors.rawQuery = 'Describe the service you need.';
  } else if (draft.rawQuery.length > 4000) {
    errors.rawQuery =
      'Service request must be 4,000 characters or fewer.';
  }

  if (!draft.preferredDate) {
    errors.preferredDate = 'Choose a preferred date.';
  } else if (draft.preferredDate < localDateValue()) {
    errors.preferredDate = 'Preferred date cannot be in the past.';
  }

  if (!draft.preferredStartTime) {
    errors.preferredStartTime = 'Choose a preferred start time.';
  }

  if (!draft.preferredEndTime) {
    errors.preferredEndTime = 'Choose a preferred end time.';
  }

  const preferredStartAt = localDateTimeToIso(draft.preferredDate, draft.preferredStartTime);
  const preferredEndAt = localDateTimeToIso(draft.preferredDate, draft.preferredEndTime);

  if (draft.preferredDate && draft.preferredStartTime && !preferredStartAt) {
    errors.preferredStartTime = 'Enter a valid preferred start time.';
  }
  if (draft.preferredDate && draft.preferredEndTime && !preferredEndAt) {
    errors.preferredEndTime = 'Enter a valid preferred end time.';
  }
  if (preferredStartAt && preferredEndAt && preferredEndAt <= preferredStartAt) {
    errors.preferredEndTime = 'End time must be later than start time.';
  }

  if (!draft.locationId) {
    errors.locationId = 'Choose a service location.';
  } else if (
    !locations.some((location) => location.id === draft.locationId)
  ) {
    errors.locationId = 'Choose a valid service location.';
  }

  if (draft.description.length > 5000) {
    errors.description =
      'Additional details must be 5,000 characters or fewer.';
  }

  const fractionDigits = currencyFractionDigits(currency);
  const minimumBudget = draft.budgetMin
    ? majorToMinorUnits(draft.budgetMin, fractionDigits)
    : null;
  const maximumBudget = draft.budgetMax
    ? majorToMinorUnits(draft.budgetMax, fractionDigits)
    : null;

  if (
    Boolean(draft.budgetMin) &&
    (minimumBudget === null || minimumBudget <= 0)
  ) {
    errors.budgetMin = `Enter a positive amount with no more than ${fractionDigits} decimal places.`;
  }

  if (
    Boolean(draft.budgetMax) &&
    (maximumBudget === null || maximumBudget <= 0)
  ) {
    errors.budgetMax = `Enter a positive amount with no more than ${fractionDigits} decimal places.`;
  }

  if (
    minimumBudget !== null &&
    maximumBudget !== null &&
    maximumBudget < minimumBudget
  ) {
    errors.budgetMax =
      'Maximum budget must be at least the minimum budget.';
  }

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
}: BookingRequestFormProps) {
  const [errors, setErrors] = useState<BookingRequestErrors>({});
  const listedPrice = typeof service.priceMinor === 'string' ? formatMinorCurrencyExact(service.priceMinor, service.currency) : formatMinorCurrency(service.priceMinor, service.currency);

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
    const nextErrors = validateQuoteRequestDraft(draft, locations, service.currency);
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
            {service.ratingCount > 0 && service.ratingAverage !== null ? <span><span aria-hidden="true">★</span> {service.ratingAverage.toFixed(1)} ({service.ratingCount})</span> : <span>{service.ratingCount > 0 ? 'Rating unavailable' : 'No ratings yet'}</span>}
            {service.verificationStatus === 'verified' ? <span><span aria-hidden="true">✓</span> Verified</span> : null}
          </div>
        </div>
        <div className="booking-request-listed-price"><span>{service.referencePrice ? 'Reference price — request a quote' : 'Listed price'}</span><strong>{listedPrice}</strong></div>
      </section>
      {errors.service ? <p className="booking-request-error booking-request-service-error" role="alert">{errors.service}</p> : null}

      <section
        className="booking-request-section"
        aria-labelledby="quote-request-service-heading"
      >
        <div className="booking-request-section-heading">
          <span>01</span>

          <div>
            <h3 id="quote-request-service-heading">
              What service do you need?
            </h3>

            <p>
              Describe the job providers should prepare a quote for.
            </p>
          </div>
        </div>

        <label
          className="booking-request-field"
          htmlFor="quote-request-summary"
        >
          <span>Service request</span>

          <input
            id="quote-request-summary"
            type="text"
            value={draft.rawQuery}
            maxLength={4000}
            onChange={(event) =>
              update('rawQuery', event.target.value)
            }
            aria-invalid={Boolean(errors.rawQuery)}
            aria-describedby={
              errors.rawQuery
                ? 'quote-request-summary-error'
                : undefined
            }
          />

          {errors.rawQuery ? (
            <small
              className="booking-request-error"
              id="quote-request-summary-error"
            >
              {errors.rawQuery}
            </small>
          ) : null}
        </label>
      </section>

      <section className="booking-request-section" aria-labelledby="booking-preferences-heading">
        <div className="booking-request-section-heading">
          <span>02</span>
          <div><h3 id="booking-preferences-heading">When would you prefer the service?</h3><p>Your provider will confirm the final schedule later.</p></div>
        </div>
        <div className="booking-request-field-grid booking-request-time-grid">
          <label className="booking-request-field" htmlFor="booking-preferred-date">
            <span>Preferred date</span>
            <input
              id="booking-preferred-date"
              type="date"
              min={localDateValue()}
              value={draft.preferredDate}
              onChange={(event) => {
                const preferredDate = event.target.value;
                onDraftChange({
                  ...draft,
                  preferredDate,
                  preferredStartTime: preferredDate ? draft.preferredStartTime : '',
                  preferredEndTime: preferredDate ? draft.preferredEndTime : '',
                });
                setErrors((current) => ({
                  ...current,
                  preferredDate: undefined,
                  preferredStartTime: preferredDate ? current.preferredStartTime : undefined,
                  preferredEndTime: preferredDate ? current.preferredEndTime : undefined,
                }));
              }}
              aria-invalid={Boolean(errors.preferredDate)}
              aria-describedby={errors.preferredDate ? 'booking-preferred-date-error' : undefined}
            />
            {errors.preferredDate ? <small className="booking-request-error" id="booking-preferred-date-error">{errors.preferredDate}</small> : null}
          </label>

          <label className="booking-request-field" htmlFor="booking-preferred-start-time">
            <span>Start time</span>
            <input
              id="booking-preferred-start-time"
              type="time"
              value={draft.preferredStartTime}
              disabled={!draft.preferredDate}
              onChange={(event) => update('preferredStartTime', event.target.value)}
              aria-invalid={Boolean(errors.preferredStartTime)}
              aria-describedby={errors.preferredStartTime ? 'booking-preferred-start-time-error' : undefined}
            />
            {errors.preferredStartTime ? <small className="booking-request-error" id="booking-preferred-start-time-error">{errors.preferredStartTime}</small> : null}
          </label>

          <label className="booking-request-field" htmlFor="booking-preferred-end-time">
            <span>End time</span>
            <input
              id="booking-preferred-end-time"
              type="time"
              value={draft.preferredEndTime}
              disabled={!draft.preferredDate}
              onChange={(event) => update('preferredEndTime', event.target.value)}
              aria-invalid={Boolean(errors.preferredEndTime)}
              aria-describedby={errors.preferredEndTime ? 'booking-preferred-end-time-error' : undefined}
            />
            {errors.preferredEndTime ? <small className="booking-request-error" id="booking-preferred-end-time-error">{errors.preferredEndTime}</small> : null}
          </label>
        </div>
      </section>

      <section className="booking-request-section" aria-labelledby="booking-location-heading">
        <div className="booking-request-section-heading">
          <span>03</span>
          <div><h3 id="booking-location-heading">Choose where the service is needed.</h3></div>
        </div>
        <label className="booking-request-field" htmlFor="booking-location">
          <span>Service location</span>
          <select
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
        <div className="booking-request-section-heading"><span>04</span><div><h3>Site photos or video</h3><p>Optional. JPEG, PNG, WebP or MP4, up to 5 MiB each.</p></div></div>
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

      <section
  className="booking-request-section"
  aria-labelledby="quote-request-budget-heading"
>
  <div className="booking-request-section-heading">
    <span>05</span>

    <div>
      <h3 id="quote-request-budget-heading">
        What is your budget?
      </h3>
    </div>
  </div>

  <div className="booking-request-field-grid">
    <label
      className="booking-request-field"
      htmlFor="quote-budget-min"
    >
      <span>
        Minimum budget <em>Optional</em>
      </span>

      <input
        id="quote-budget-min"
        type="number"
        min="0"
        step="0.01"
        value={draft.budgetMin}
        onChange={(event) =>
          update('budgetMin', event.target.value)
        }
        aria-invalid={Boolean(errors.budgetMin)}
      />

      {errors.budgetMin ? (
        <small className="booking-request-error">
          {errors.budgetMin}
        </small>
      ) : null}
    </label>

    <label
      className="booking-request-field"
      htmlFor="quote-budget-max"
    >
      <span>
        Maximum budget <em>Optional</em>
      </span>

      <input
        id="quote-budget-max"
        type="number"
        min="0"
        step="0.01"
        value={draft.budgetMax}
        onChange={(event) =>
          update('budgetMax', event.target.value)
        }
        aria-invalid={Boolean(errors.budgetMax)}
      />

      {errors.budgetMax ? (
        <small className="booking-request-error">
          {errors.budgetMax}
        </small>
      ) : null}
    </label>
  </div>
</section>

      <section className="booking-request-section" aria-labelledby="booking-notes-heading">
        <div className="booking-request-section-heading">
          <span>06</span>
          <div><h3 id="booking-notes-heading">Anything else the provider should know?</h3></div>
        </div>
        <label className="booking-request-field" htmlFor="booking-notes">
          <span>Additional details <em>Optional</em></span>
          <textarea
            id="booking-notes"
            value={draft.description}
            maxLength={5000}
            rows={5}
            placeholder="Describe anything the provider should know about the job."
            onChange={(event) => update('description', event.target.value)}
            aria-invalid={Boolean(errors.description)}
            aria-describedby="booking-notes-count"
          />
          <small className="booking-request-count" id="booking-notes-count">{draft.description.length.toLocaleString()} / 5,000</small>
          {errors.description ? <small className="booking-request-error">{errors.description}</small> : null}
        </label>
      </section>
    </div>

    <footer className="booking-request-actions">
      <button className="booking-request-secondary" type="button" onClick={onBack}>Back</button>
      <button className="booking-request-continue" type="submit">Continue to Review</button>
    </footer>
  </form>;
}
