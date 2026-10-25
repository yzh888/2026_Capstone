import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { formatLocale } from '../../i18n';
import type { Location } from '../../types/api';
import type { ServicePresentation } from '../../types/servicePresentation';
import type { LocationsStatus } from '../../hooks/useLocations';
import { formatMinorCurrencyExact } from '../../utils/currency';
import { formatLocationLabel } from '../../utils/location';
import { categoryLabel } from '../../utils/category';
import { businessDate, TIME_WINDOWS, validDate, windowAvailable } from '../../utils/quotePreference';
import type { ServiceRequestUrgency } from '../../types/api';
import { userMessageText, type UserMessage } from '../../utils/errors';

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
  service?: UserMessage;
  preferredDate?: UserMessage;
  preferredWindow?: UserMessage;
  locationId?: UserMessage;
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

export function formatOneDecimal(value: number) {
  return new Intl.NumberFormat(formatLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false }).format(value);
}

export function validateQuoteRequestDraft(draft: BookingRequestDraft, locations: Location[], service: ServicePresentation): BookingRequestErrors {
  const errors: BookingRequestErrors = {};
  if (!draft.preferredDate) errors.preferredDate = { key: 'serviceDetail.validation.dateRequired' };
  else if (!validDate(draft.preferredDate)) errors.preferredDate = { key: 'serviceDetail.validation.dateInvalid' };
  else if (draft.preferredDate < businessDate()) errors.preferredDate = { key: 'serviceDetail.validation.datePast' };
  if (!draft.preferredWindow) errors.preferredWindow = { key: 'serviceDetail.validation.windowRequired' };
  else if (!windowAvailable(draft.preferredDate, draft.preferredWindow)) errors.preferredWindow = { key: 'serviceDetail.validation.windowInvalid' };
  if (draft.serviceId !== service.serviceId || draft.providerId !== service.providerId || !draft.serviceId || !draft.providerId) errors.service = { key: 'serviceDetail.validation.serviceChanged' };
  else if (typeof service.title !== 'string' || !service.title.trim()) errors.service = { key: 'serviceDetail.validation.serviceNameMissing' };
  else if (service.title.trim().length > 4000) errors.service = { key: 'serviceDetail.validation.serviceNameTooLong' };
  if (!locations.some(location => location.id === draft.locationId)) errors.locationId = { key: 'serviceDetail.validation.locationInvalid' };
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
  const { t } = useTranslation();
  const [errors, setErrors] = useState<BookingRequestErrors>({});
  useEffect(() => {
    const revalidate = () => {
      if (document.visibilityState === 'hidden') return;
      if (draft.preferredWindow && !windowAvailable(draft.preferredDate, draft.preferredWindow)) {
        onDraftChange({ ...draft, preferredWindow: '' });
        setErrors(current => ({ ...current, preferredWindow: { key: 'serviceDetail.validation.windowStarted' } }));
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
    if (invalid) { setErrors((current) => ({ ...current, service: { key: 'serviceDetail.validation.attachmentsInvalid' } })); return; }
    const unique = [...files];
    selected.forEach((file) => { if (!unique.some((item) => item.name === file.name && item.size === file.size && item.lastModified === file.lastModified)) unique.push(file); });
    if (unique.length > 10) { setErrors((current) => ({ ...current, service: { key: 'serviceDetail.validation.attachmentsTooMany' } })); return; }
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
        <div className="booking-request-listed-price"><span>{t('serviceDetail.summary.listedPrice')}</span><strong>{service.referencePrice ? t('serviceDetail.summary.referencePrice', { price: listedPrice }) : listedPrice}</strong></div>
      </section>
      {submitError ? <p role="alert" className="booking-request-error">{submitError}</p> : null}
      {errors.service ? <p className="booking-request-error booking-request-service-error" role="alert">{userMessageText(errors.service)}</p> : null}

      <section className="booking-request-section" aria-labelledby="booking-preferences-heading">
        <div className="booking-request-section-heading">
          <span>01</span>
          <div><h3 id="booking-preferences-heading">{t('serviceDetail.form.whenHeading')}</h3><p>{t('serviceDetail.form.whenHelp')}</p></div>
        </div>
        <div className="booking-request-field-grid quote-preferred-date">
          <label className="booking-request-field" htmlFor="booking-preferred-date">
            <span>{t('serviceDetail.form.preferredDate')}</span>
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
            {errors.preferredDate ? <small className="booking-request-error" id="booking-preferred-date-error">{userMessageText(errors.preferredDate)}</small> : null}
          </label>

        </div>
        <fieldset className="booking-request-field quote-time-windows" disabled={!draft.preferredDate} aria-describedby="quote-window-hint quote-window-error" aria-invalid={Boolean(errors.preferredWindow)}>
          <legend>{t('serviceDetail.form.preferredWindow')}</legend>
          <p id="quote-window-hint" className="booking-request-hint">{draft.preferredDate ? t('serviceDetail.form.windowHint') : t('serviceDetail.form.chooseDateFirst')} {t('serviceDetail.form.sydneyTime')}</p>
          {TIME_WINDOWS.map(option => <label key={option.value} className="quote-window-option">
            <input type="radio" name="preferredWindow" value={option.value} checked={draft.preferredWindow === option.value} disabled={!windowAvailable(draft.preferredDate, option.value)} onChange={() => update('preferredWindow', option.value)} />
            <span>{option.label}{draft.preferredDate && !windowAvailable(draft.preferredDate, option.value) ? ` ${t('serviceDetail.form.unavailable')}` : ''}</span>
          </label>)}
          <small id="quote-window-error" className="booking-request-error" role="alert">{errors.preferredWindow ? userMessageText(errors.preferredWindow) : ''}</small>
        </fieldset>
      </section>

      <section className="booking-request-section" aria-labelledby="booking-location-heading">
        <div className="booking-request-section-heading">
          <span>02</span>
          <div><h3 id="booking-location-heading">{t('serviceDetail.form.locationHeading')}</h3></div>
        </div>
        <label className="booking-request-field" htmlFor="booking-location">
          <span>{t('serviceDetail.form.serviceLocation')}</span>
          <select
            aria-label={t('serviceDetail.form.serviceLocation')}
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
        <div className="booking-request-section-heading"><span>03</span><div><h3>{t('serviceDetail.form.attachmentsHeading')}</h3><p>{t('serviceDetail.form.attachmentsHelp')}</p></div></div>
        <input aria-label={t('serviceDetail.form.chooseFiles')} type="file" accept="image/jpeg,image/png,image/webp,video/mp4" multiple onChange={(event) => { addFiles(event.target.files); event.currentTarget.value = ''; }} />
        {files.length ? <ul>{files.map((file, index) => <li key={`${file.name}-${file.lastModified}`}>{file.type.startsWith('image/') ? <img alt={t('serviceDetail.form.selectedImageAlt')} src={URL.createObjectURL(file)} style={{ width: 64, height: 48, objectFit: 'cover' }} /> : <span>{t('serviceDetail.form.video')}</span>} {file.name} · {t('serviceDetail.form.fileSize', { size: formatOneDecimal(file.size / 1024 / 1024) })}<button type="button" onClick={() => onDraftChange({ ...draft, attachments: files.filter((_, itemIndex) => itemIndex !== index) })}>{t('serviceDetail.form.remove')}</button></li>)}</ul> : null}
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

    </div>

    <footer className="booking-request-actions">
      <button className="booking-request-secondary" type="button" onClick={onBack}>{t('serviceDetail.form.back')}</button>
      <button className="booking-request-continue" type="submit">{t('serviceDetail.form.continue')}</button>
    </footer>
  </form>;
}
