import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { formatLocale } from '../../i18n';
import type { Location } from '../../types/api';
import type { ServicePresentation } from '../../types/servicePresentation';
import type { LocationsStatus } from '../../hooks/useLocations';
import { formatServicePrice } from '../../utils/currency';
import { formatLocationLabel } from '../../utils/location';
import { categoryLabel } from '../../utils/category';
import { currencyFractionDigits, localDateTimeToIso, majorToMinorUnits } from '../../utils/quoteRequest';
import type { ServiceRequestUrgency } from '../../types/api';
import { userMessageText, type UserMessage } from '../../utils/errors';
import { focusFirstInvalid } from '../../utils/formValidation';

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
  service?: UserMessage;
  rawQuery?: UserMessage;
  preferredDate?: UserMessage;
  preferredStartTime?: UserMessage;
  preferredEndTime?: UserMessage;
  locationId?: UserMessage;
  description?: UserMessage;
  budgetMin?: UserMessage;
  budgetMax?: UserMessage;
}

const BOOKING_REQUEST_FIELD_IDS: Record<Exclude<keyof BookingRequestErrors, 'service'>, string> = {
  rawQuery: 'quote-request-summary',
  preferredDate: 'booking-preferred-date',
  preferredStartTime: 'booking-preferred-start-time',
  preferredEndTime: 'booking-preferred-end-time',
  locationId: 'booking-location',
  budgetMin: 'quote-budget-min',
  budgetMax: 'quote-budget-max',
  description: 'booking-notes',
};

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

export function formatOneDecimal(value: number) {
  return new Intl.NumberFormat(formatLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false }).format(value);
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
    errors.service = { key: 'serviceDetail.validation.serviceMissing' };
  }

  if (!draft.rawQuery.trim()) {
    errors.rawQuery = { key: 'serviceDetail.validation.rawQueryRequired' };
  } else if (draft.rawQuery.length > 4000) {
    errors.rawQuery = { key: 'serviceDetail.validation.rawQueryTooLong' };
  }

  if (!draft.preferredDate) {
    errors.preferredDate = { key: 'serviceDetail.validation.dateRequired' };
  } else if (draft.preferredDate < localDateValue()) {
    errors.preferredDate = { key: 'serviceDetail.validation.datePast' };
  }

  if (!draft.preferredStartTime) {
    errors.preferredStartTime = { key: 'serviceDetail.validation.startRequired' };
  }

  if (!draft.preferredEndTime) {
    errors.preferredEndTime = { key: 'serviceDetail.validation.endRequired' };
  }

  const preferredStartAt = localDateTimeToIso(draft.preferredDate, draft.preferredStartTime);
  const preferredEndAt = localDateTimeToIso(draft.preferredDate, draft.preferredEndTime);

  if (draft.preferredDate && draft.preferredStartTime && !preferredStartAt) {
    errors.preferredStartTime = { key: 'serviceDetail.validation.startInvalid' };
  }
  if (draft.preferredDate && draft.preferredEndTime && !preferredEndAt) {
    errors.preferredEndTime = { key: 'serviceDetail.validation.endInvalid' };
  }
  if (preferredStartAt && preferredEndAt && preferredEndAt <= preferredStartAt) {
    errors.preferredEndTime = { key: 'serviceDetail.validation.endBeforeStart' };
  }

  if (!draft.locationId) {
    errors.locationId = { key: 'serviceDetail.validation.locationRequired' };
  } else if (
    !locations.some((location) => location.id === draft.locationId)
  ) {
    errors.locationId = { key: 'serviceDetail.validation.locationInvalid' };
  }

  if (draft.description.length > 5000) {
    errors.description = { key: 'serviceDetail.validation.descriptionTooLong' };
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
    errors.budgetMin = { key: 'serviceDetail.validation.budgetAmount', values: { digits: fractionDigits ?? 2 } };
  }

  if (
    Boolean(draft.budgetMax) &&
    (maximumBudget === null || maximumBudget <= 0)
  ) {
    errors.budgetMax = { key: 'serviceDetail.validation.budgetAmount', values: { digits: fractionDigits ?? 2 } };
  }

  if (
    minimumBudget !== null &&
    maximumBudget !== null &&
    maximumBudget < minimumBudget
  ) {
    errors.budgetMax = { key: 'serviceDetail.validation.budgetMaxBelowMin' };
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
  const { t } = useTranslation();
  const [errors, setErrors] = useState<BookingRequestErrors>({});
  const listedPrice = formatServicePrice(service.priceMinor, service.currency);
  const listedPriceLabel = service.referencePrice ? t('serviceDetail.summary.referencePrice', { price: listedPrice }) : listedPrice;

  const update = <Key extends keyof BookingRequestDraft>(key: Key, value: BookingRequestDraft[Key]) => {
    onDraftChange({ ...draft, [key]: value });
    setErrors((current) => ({ ...current, [key]: undefined }));
  };
  const files = draft.attachments ?? [];
  const addFiles = (next: FileList | null) => {
    const accepted = new Set(['image/jpeg', 'image/png', 'image/webp', 'video/mp4']);
    const selected = Array.from(next ?? []);
    const invalid = selected.find((file) => !accepted.has(file.type) || file.size > 5 * 1024 * 1024);
    if (invalid) { setErrors((current) => ({ ...current, service: { key: 'serviceDetail.validation.attachmentsInvalid' } })); return; }
    const unique = [...files];
    selected.forEach((file) => { if (!unique.some((item) => item.name === file.name && item.size === file.size && item.lastModified === file.lastModified)) unique.push(file); });
    if (unique.length > 10) { setErrors((current) => ({ ...current, service: { key: 'serviceDetail.validation.attachmentsTooMany' } })); return; }
    onDraftChange({ ...draft, attachments: unique }); setErrors((current) => ({ ...current, service: undefined }));
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextErrors = validateQuoteRequestDraft(draft, locations, service.currency);
    // A number input reports non-numeric text as an empty value, so check the browser's flag too.
    const form = event.currentTarget;
    const budgetAmountError = { key: 'serviceDetail.validation.budgetAmount', values: { digits: currencyFractionDigits(service.currency) ?? 2 } };
    if (form.querySelector<HTMLInputElement>('#quote-budget-min')?.validity.badInput) nextErrors.budgetMin = budgetAmountError;
    if (form.querySelector<HTMLInputElement>('#quote-budget-max')?.validity.badInput) nextErrors.budgetMax = budgetAmountError;
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length === 0) onContinue();
    else focusFirstInvalid(BOOKING_REQUEST_FIELD_IDS, nextErrors);
  };

  return <form className="booking-request-form" onSubmit={submit} noValidate>
    <div className="booking-request-scroll">
      <header className="booking-request-header">
        <button className="booking-request-back" type="button" onClick={onBack}><span aria-hidden="true">←</span> {t('serviceDetail.form.backToDetails')}</button>
        <p className="search-eyebrow">{t('serviceDetail.form.eyebrow')}</p>
        <h2 id={headingId} data-service-modal-step-heading tabIndex={-1}>{t('serviceDetail.form.title')}</h2>
        <p>{t('serviceDetail.form.intro')}</p>
        {/* request be visible to other eligible providers. */}
      </header>

      <section className="booking-request-summary" aria-label={t('serviceDetail.summary.selectedService')}>
        <div>
          <span>{categoryLabel(service.categoryName)}</span>
          <h3>{service.title}</h3>
          <p>{service.businessName}</p>
          <div className="booking-request-summary-meta">
            {service.ratingCount > 0 && service.ratingAverage != null ? <span><span aria-hidden="true">★</span> {formatOneDecimal(service.ratingAverage)} ({service.ratingCount})</span> : <span>{service.ratingCount === 0 ? t('serviceDetail.summary.noRatings') : t('serviceDetail.summary.ratingUnavailable')}</span>}
            {service.verificationStatus === 'verified' ? <span><span aria-hidden="true">✓</span> {t('serviceDetail.summary.verified')}</span> : null}
          </div>
        </div>
        <div className="booking-request-listed-price"><span>{t('serviceDetail.summary.listedPrice')}</span><strong>{listedPriceLabel}</strong></div>
      </section>
      {errors.service ? <p className="booking-request-error booking-request-service-error" role="alert">{userMessageText(errors.service)}</p> : null}

      <section
        className="booking-request-section"
        aria-labelledby="quote-request-service-heading"
      >
        <div className="booking-request-section-heading">
          <span>01</span>

          <div>
            <h3 id="quote-request-service-heading">
              {t('serviceDetail.form.serviceHeading')}
            </h3>

            <p>
              {t('serviceDetail.form.serviceHelp')}
            </p>
          </div>
        </div>

        <label
          className="booking-request-field"
          htmlFor="quote-request-summary"
        >
          <span>{t('serviceDetail.form.serviceRequest')}</span>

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
              {userMessageText(errors.rawQuery)}
            </small>
          ) : null}
        </label>
      </section>

      <section className="booking-request-section" aria-labelledby="booking-preferences-heading">
        <div className="booking-request-section-heading">
          <span>02</span>
          <div><h3 id="booking-preferences-heading">{t('serviceDetail.form.whenHeading')}</h3><p>{t('serviceDetail.form.whenHelp')}</p></div>
        </div>
        <div className="booking-request-field-grid booking-request-time-grid">
          <label className="booking-request-field" htmlFor="booking-preferred-date">
            <span>{t('serviceDetail.form.preferredDate')}</span>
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
            {errors.preferredDate ? <small className="booking-request-error" id="booking-preferred-date-error">{userMessageText(errors.preferredDate)}</small> : null}
          </label>

          <label className="booking-request-field" htmlFor="booking-preferred-start-time">
            <span>{t('serviceDetail.form.startTime')}</span>
            <input
              id="booking-preferred-start-time"
              type="time"
              value={draft.preferredStartTime}
              disabled={!draft.preferredDate}
              onChange={(event) => update('preferredStartTime', event.target.value)}
              aria-invalid={Boolean(errors.preferredStartTime)}
              aria-describedby={errors.preferredStartTime ? 'booking-preferred-start-time-error' : undefined}
            />
            {errors.preferredStartTime ? <small className="booking-request-error" id="booking-preferred-start-time-error">{userMessageText(errors.preferredStartTime)}</small> : null}
          </label>

          <label className="booking-request-field" htmlFor="booking-preferred-end-time">
            <span>{t('serviceDetail.form.endTime')}</span>
            <input
              id="booking-preferred-end-time"
              type="time"
              value={draft.preferredEndTime}
              disabled={!draft.preferredDate}
              onChange={(event) => update('preferredEndTime', event.target.value)}
              aria-invalid={Boolean(errors.preferredEndTime)}
              aria-describedby={errors.preferredEndTime ? 'booking-preferred-end-time-error' : undefined}
            />
            {errors.preferredEndTime ? <small className="booking-request-error" id="booking-preferred-end-time-error">{userMessageText(errors.preferredEndTime)}</small> : null}
          </label>
        </div>
      </section>

      <section className="booking-request-section" aria-labelledby="booking-location-heading">
        <div className="booking-request-section-heading">
          <span>03</span>
          <div><h3 id="booking-location-heading">{t('serviceDetail.form.locationHeading')}</h3></div>
        </div>
        <label className="booking-request-field" htmlFor="booking-location">
          <span>{t('serviceDetail.form.serviceLocation')}</span>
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
                ? t('serviceDetail.form.loadingLocations')
                : locationsStatus === 'error'
                  ? t('serviceDetail.form.locationsUnavailable')
                  : locations.length === 0
                    ? t('serviceDetail.form.noLocations')
                    : t('serviceDetail.form.chooseLocation')}
            </option>
            {locations.map((location) => <option value={location.id} key={location.id}>{formatLocationLabel(location)}</option>)}
          </select>
          <small className="booking-request-hint" id="booking-location-hint">{t('serviceDetail.form.locationHint')}</small>
          {locationsStatus === 'error' ? <small className="booking-request-error">{t('serviceDetail.form.locationsError')}</small> : null}
          {errors.locationId ? <small className="booking-request-error" id="booking-location-error">{userMessageText(errors.locationId)}</small> : null}
        </label>
      </section>
      <section className="booking-request-section" aria-label={t('serviceDetail.form.attachmentsHeading')}>
        <div className="booking-request-section-heading"><span>04</span><div><h3>{t('serviceDetail.form.attachmentsHeading')}</h3><p>{t('serviceDetail.form.attachmentsHelp')}</p></div></div>
        <input aria-label={t('serviceDetail.form.chooseFiles')} type="file" accept="image/jpeg,image/png,image/webp,video/mp4" multiple onChange={(event) => { addFiles(event.target.files); event.currentTarget.value = ''; }} />
        {files.length ? <ul>{files.map((file, index) => <li key={`${file.name}-${file.lastModified}`}>{file.type.startsWith('image/') ? <img alt={t('serviceDetail.form.selectedImageAlt')} src={URL.createObjectURL(file)} style={{ width: 64, height: 48, objectFit: 'cover' }} /> : <span>{t('serviceDetail.form.video')}</span>} {file.name} · {t('serviceDetail.form.fileSize', { size: formatOneDecimal(file.size / 1024 / 1024) })} <button type="button" onClick={() => onDraftChange({ ...draft, attachments: files.filter((_, itemIndex) => itemIndex !== index) })}>{t('serviceDetail.form.remove')}</button></li>)}</ul> : null}
      </section>

      <section className="booking-request-section" aria-labelledby="booking-urgency-heading">
        <div className="booking-request-section-heading">
          <span>04</span>
          <div><h3 id="booking-urgency-heading">{t('serviceDetail.form.urgencyHeading')}</h3><p>{t('serviceDetail.form.urgencyHelp')}</p></div>
        </div>
        <label className="booking-request-field" htmlFor="booking-urgency">
          <span>{t('serviceDetail.form.urgency')}</span>
          <select id="booking-urgency" value={draft.urgency} onChange={(event) => update('urgency', event.target.value as ServiceRequestUrgency)}>
            <option value="low">{t('serviceDetail.urgency.low')}</option>
            <option value="normal">{t('serviceDetail.urgency.normal')}</option>
            <option value="high">{t('serviceDetail.urgency.high')}</option>
            <option value="emergency">{t('serviceDetail.urgency.emergency')}</option>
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
        {t('serviceDetail.form.budgetHeading')}
      </h3>
    </div>
  </div>

  <div className="booking-request-field-grid">
    <label
      className="booking-request-field"
      htmlFor="quote-budget-min"
    >
      <span>
        {t('serviceDetail.form.minimumBudget')} <em>{t('serviceDetail.form.optional')}</em>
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
        aria-describedby={errors.budgetMin ? 'quote-budget-min-error' : undefined}
      />

      {errors.budgetMin ? (
        <small className="booking-request-error" id="quote-budget-min-error">
          {userMessageText(errors.budgetMin)}
        </small>
      ) : null}
    </label>

    <label
      className="booking-request-field"
      htmlFor="quote-budget-max"
    >
      <span>
        {t('serviceDetail.form.maximumBudget')} <em>{t('serviceDetail.form.optional')}</em>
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
        aria-describedby={errors.budgetMax ? 'quote-budget-max-error' : undefined}
      />

      {errors.budgetMax ? (
        <small className="booking-request-error" id="quote-budget-max-error">
          {userMessageText(errors.budgetMax)}
        </small>
      ) : null}
    </label>
  </div>
</section>

      <section className="booking-request-section" aria-labelledby="booking-notes-heading">
        <div className="booking-request-section-heading">
          <span>06</span>
          <div><h3 id="booking-notes-heading">{t('serviceDetail.form.notesHeading')}</h3></div>
        </div>
        <label className="booking-request-field" htmlFor="booking-notes">
          <span>{t('serviceDetail.form.additionalDetails')} <em>{t('serviceDetail.form.optional')}</em></span>
          <textarea
            id="booking-notes"
            value={draft.description}
            maxLength={5000}
            rows={5}
            placeholder={t('serviceDetail.form.notesPlaceholder')}
            onChange={(event) => update('description', event.target.value)}
            aria-invalid={Boolean(errors.description)}
            aria-describedby={errors.description ? 'booking-notes-count booking-notes-error' : 'booking-notes-count'}
          />
          <small className="booking-request-count" id="booking-notes-count">{draft.description.length.toLocaleString(formatLocale())} / {(5000).toLocaleString(formatLocale())}</small>
          {errors.description ? <small className="booking-request-error" id="booking-notes-error">{userMessageText(errors.description)}</small> : null}
        </label>
      </section>
    </div>

    <footer className="booking-request-actions">
      <button className="booking-request-secondary" type="button" onClick={onBack}>{t('serviceDetail.form.back')}</button>
      <button className="booking-request-continue" type="submit">{t('serviceDetail.form.continue')}</button>
    </footer>
  </form>;
}
