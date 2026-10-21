import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import { formatLocale } from '../../i18n';
import { serviceRequestsApi } from '../../api/serviceRequests';
import type { LocationsStatus } from '../../hooks/useLocations';
import type { Location } from '../../types/api';
import type { ServicePresentation } from '../../types/servicePresentation';
import { formatServicePrice } from '../../utils/currency';
import { formatLocationLabel } from '../../utils/location';
import { categoryLabel } from '../../utils/category';
import { messageForError } from '../../utils/errors';
import { buildServiceRequestPayload } from '../../utils/quoteRequest';
import { BookingRequestForm, formatOneDecimal, type BookingRequestDraft } from '../booking/BookingRequestForm';

const categoryStyles: Record<string, string> = {
  Cleaning: 'sage',
  Electrician: 'sky',
  Plumbing: 'blue',
  Locksmith: 'sand',
  'Air-conditioner Maintenance': 'mint',
  'Home Appliance Repair': 'lilac',
};

function categoryMark(categoryName: string) {
  return categoryName
    .split(/[\s-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase();
}

interface ServiceDetailModalProps {
  service: ServicePresentation;
  locations: Location[];
  locationsStatus: LocationsStatus;
  onClose: () => void;
  initialStep?: ServiceModalStep;
}

type ServiceModalStep = 'detail' | 'booking' | 'review';

export function ServiceDetailModal({ service, locations, locationsStatus, onClose, initialStep = 'detail' }: ServiceDetailModalProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const modalRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const previousStepRef = useRef<ServiceModalStep>('detail');
  const [step, setStep] = useState<ServiceModalStep>(initialStep);
  const [submitStatus, setSubmitStatus] = useState<'idle' | 'submitting' | 'success' | 'error'>('idle');
  const [submitError, setSubmitError] = useState<{ error: unknown; attachmentsFailed: boolean } | null>(null);
  const [createdRequestId, setCreatedRequestId] = useState<string | null>(null);
  const uploadedFiles = useRef(new Set<string>());

  const [draft, setDraft] = useState<BookingRequestDraft>({
    serviceId: service.serviceId,
    providerId: service.providerId,

    rawQuery: service.title,
    preferredDate: '',
    preferredStartTime: '',
    preferredEndTime: '',
    locationId: '',
    description: '',
    urgency: 'normal',

    budgetMin: '',
    budgetMax: '',
    attachments: [],
  });
  const titleId = `service-${step}-title-${service.serviceId}`;
  const descriptionId = `service-detail-description-${service.serviceId}`;
  const tone = categoryStyles[service.categoryName] ?? 'sage';
  const formattedPrice = formatServicePrice(service.priceMinor, service.currency);
  const priceLabel = service.referencePrice ? t('serviceDetail.summary.referencePrice', { price: formattedPrice }) : formattedPrice;
  const categoryName = categoryLabel(service.categoryName);
  const selectedBookingLocation = locations.find((location) => location.id === draft.locationId);

  useEffect(() => {
    const root = document.getElementById('root');
    const rootWasInert = root?.hasAttribute('inert') ?? false;
    const previousAriaHidden = root?.getAttribute('aria-hidden');
    const previousOverflow = document.body.style.overflow;
    const previousPaddingRight = document.body.style.paddingRight;
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;

    document.body.style.overflow = 'hidden';
    if (scrollbarWidth > 0) document.body.style.paddingRight = `${scrollbarWidth}px`;
    root?.setAttribute('inert', '');
    root?.setAttribute('aria-hidden', 'true');
    closeRef.current?.focus();

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !modalRef.current) return;

      const focusable = Array.from(modalRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ));
      if (focusable.length === 0) {
        event.preventDefault();
        modalRef.current.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      document.body.style.paddingRight = previousPaddingRight;
      if (!rootWasInert) root?.removeAttribute('inert');

      if (previousAriaHidden == null) {
        root?.removeAttribute('aria-hidden');
      } else {
        root?.setAttribute('aria-hidden', previousAriaHidden);
      }
    };
  }, [onClose]);

  useEffect(() => {
    if (previousStepRef.current !== step) {
      modalRef.current?.querySelector<HTMLElement>('[data-service-modal-step-heading]')?.focus();
      previousStepRef.current = step;
    }
  }, [step]);

  const keepFocusInside = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Tab' && document.activeElement === document.body) {
      event.preventDefault();
      closeRef.current?.focus();
    }
  };

  const closeFromOverlay = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) onClose();
  };

  const submitRequest = async () => {
    if (submitStatus === 'submitting') return;

    setSubmitStatus('submitting');
    setSubmitError(null);
    try {
      const payload = buildServiceRequestPayload(service, draft);
      const { serviceRequest } = createdRequestId
        ? { serviceRequest: { id: createdRequestId } }
        : await serviceRequestsApi.create(payload);
      if (!createdRequestId) setCreatedRequestId(serviceRequest.id);
      const files = draft.attachments ?? [];
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index]; const key = `${file.name}-${file.size}-${file.lastModified}`;
        if (uploadedFiles.current.has(key)) continue;
        await serviceRequestsApi.uploadAttachment(serviceRequest.id, file);
        uploadedFiles.current.add(key);
      }
      setSubmitStatus('success');
      navigate(`/customer/requests/${serviceRequest.id}`, {
        replace: true,
        state: { successMessage: { key: 'serviceDetail.review.submitted' } },
      });
    } catch (error) {
      setSubmitStatus('error');
      setSubmitError({ error, attachmentsFailed: Boolean(createdRequestId) });
    }
  };

  return createPortal(
    <div className="service-detail-overlay" onClick={closeFromOverlay}>
      <div
        className={`service-detail-modal service-detail-modal--${step}`}
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={step === 'detail' ? descriptionId : undefined}
        tabIndex={-1}
        onKeyDown={keepFocusInside}
      >
        <button ref={closeRef} className="service-detail-close" type="button" aria-label={t('serviceDetail.detail.closeDialog')} onClick={onClose}>×</button>

        {step === 'detail' ? <><div className="service-detail-scroll">
          <header className="service-detail-hero">
            <div className={`service-detail-visual service-detail-visual--${tone}`} aria-hidden="true">
              <span>{categoryMark(categoryName)}</span>
              <small>{categoryName}</small>
            </div>
            <div className="service-detail-identity">
              <p className="service-detail-category">{categoryName}</p>
              <h2 id={titleId} data-service-modal-step-heading tabIndex={-1}>{service.title}</h2>
              <div className="service-detail-provider-row">
                <p className="service-detail-provider"><Trans i18nKey="serviceDetail.detail.providedBy" values={{ name: service.businessName }} components={{ strong: <strong /> }} /></p>
                <Link className="service-detail-profile-link" to={`/providers/${service.providerId}`}>{t('serviceDetail.detail.viewProfile')}</Link>
              </div>
              <div className="service-detail-meta">
                {service.ratingCount > 0 && service.ratingAverage != null
                  ? <span className="service-detail-rating" aria-label={t('serviceDetail.detail.ratingAria', { rating: formatOneDecimal(service.ratingAverage), count: service.ratingCount })}><span aria-hidden="true">★</span> {t('serviceDetail.detail.ratingSummary', { rating: formatOneDecimal(service.ratingAverage), count: service.ratingCount })}</span>
                  : <span className="service-detail-rating service-detail-rating--empty">{service.ratingCount === 0 ? t('serviceDetail.summary.noRatings') : t('serviceDetail.summary.ratingUnavailable')}</span>}
                {service.verificationStatus === 'verified' ? <span className="service-detail-verified"><span aria-hidden="true">✓</span> {t('serviceDetail.summary.verified')}</span> : null}
                {service.distanceKm != null ? <span>{service.distanceBasis === 'service_area_centre' ? t('serviceDetail.detail.kmToCentre', { distance: formatOneDecimal(service.distanceKm) }) : t('serviceDetail.detail.kmAway', { distance: formatOneDecimal(service.distanceKm) })}</span> : null}
              </div>
            </div>
          </header>

          <section className="service-detail-section">
            <p className="search-eyebrow">{t('serviceDetail.detail.aboutEyebrow')}</p>
            <h3>{t('serviceDetail.detail.includesHeading')}</h3>
            <p className="service-detail-description" id={descriptionId}>{service.description || t('serviceDetail.detail.noDescription')}</p>
          </section>

          <section className="service-detail-section">
            <p className="search-eyebrow">{t('serviceDetail.detail.infoEyebrow')}</p>
            <h3>{t('serviceDetail.detail.atAGlance')}</h3>
            <dl className="service-detail-info-grid">
              <div><dt>{t('serviceDetail.detail.category')}</dt><dd>{categoryName}</dd></div>
              <div><dt>{t('serviceDetail.detail.provider')}</dt><dd>{service.businessName}</dd></div>
              <div><dt>{t('serviceDetail.summary.listedPrice')}</dt><dd>{priceLabel}</dd></div>
              {service.distanceKm != null ? <div><dt>{service.distanceBasis === 'service_area_centre' ? t('serviceDetail.detail.distanceToCentre') : t('serviceDetail.detail.distance')}</dt><dd>{service.distanceBasis === 'service_area_centre' ? t('serviceDetail.detail.kmToCentre', { distance: formatOneDecimal(service.distanceKm) }) : t('serviceDetail.detail.kmAway', { distance: formatOneDecimal(service.distanceKm) })}</dd></div> : null}
            </dl>
          </section>
        </div>

          <footer className="service-detail-footer">
            <div className="service-detail-price"><span>{t('serviceDetail.summary.listedPrice')}</span><strong>{priceLabel}</strong></div>
            <button className="service-detail-message-button" type="button" onClick={() => { onClose(); navigate(`/customer/messages/new?providerId=${encodeURIComponent(service.providerId)}`); }}>{t('serviceDetail.detail.message')}</button>
            <button className="service-detail-booking-button" type="button" onClick={() => setStep('booking')}>{t('serviceDetail.detail.requestQuote')}</button>
          </footer></> : null}

        {step === 'booking' ? <BookingRequestForm
          service={service}
          locations={locations}
          locationsStatus={locationsStatus}
          draft={draft}
          headingId={titleId}
          onDraftChange={setDraft}
          onBack={() => setStep('detail')}
          onContinue={() => setStep('review')}
        /> : null}

        {step === 'review' ? <div className="booking-review-step">
          <div className="booking-review-scroll">
            <header className="booking-request-header">
              <button className="booking-request-back" type="button" onClick={() => setStep('booking')}><span aria-hidden="true">←</span> {t('serviceDetail.review.backToEdit')}</button>
              <p className="search-eyebrow">{t('serviceDetail.review.eyebrow')}</p>
              <h2 id={titleId} data-service-modal-step-heading tabIndex={-1}>{t('serviceDetail.review.title')}</h2>
              <p>{t('serviceDetail.review.intro')}</p>
            </header>

            <section className="booking-request-summary" aria-label={t('serviceDetail.summary.selectedService')}>
              <div><span>{categoryName}</span><h3>{service.title}</h3><p>{service.businessName}</p></div>
              <div className="booking-request-listed-price"><span>{t('serviceDetail.summary.listedPrice')}</span><strong>{priceLabel}</strong></div>
            </section>

            <section className="booking-review-card" aria-label={t('serviceDetail.review.detailsLabel')}>
              <dl>
                <div>
                  <dt>{t('serviceDetail.review.serviceNeeded')}</dt>
                  <dd>{draft.rawQuery}</dd>
                </div>
                <div>
                  <dt>{t('serviceDetail.review.preferredDate')}</dt>
                  <dd>{new Date(`${draft.preferredDate}T00:00:00`).toLocaleDateString(formatLocale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</dd>
                </div>
                <div><dt>{t('serviceDetail.review.preferredTime')}</dt><dd>{draft.preferredStartTime}–{draft.preferredEndTime}</dd></div>
                <div>
                  <dt>{t('serviceDetail.review.serviceLocation')}</dt>
                  <dd>{selectedBookingLocation ? formatLocationLabel(selectedBookingLocation) : t('serviceDetail.review.locationUnavailable')}</dd>
                </div>

                <div>
                  <dt>{t('serviceDetail.review.additionalDetails')}</dt>
                  <dd>{draft.description.trim() || t('serviceDetail.review.noneProvided')}</dd>
                </div>
                <div>
                  <dt>{t('serviceDetail.review.budget')}</dt>
                  <dd>
                    {draft.budgetMin || draft.budgetMax
                      ? t('serviceDetail.review.budgetRange', {
                        currency: service.currency,
                        min: draft.budgetMin || '0',
                        max: draft.budgetMax || t('serviceDetail.review.noMaximum'),
                      })
                      : t('serviceDetail.review.notSpecified')}
                  </dd>
                </div>
                <div><dt>{t('serviceDetail.review.urgency')}</dt><dd className="capitalize">{t(`serviceDetail.urgency.${draft.urgency}`)}</dd></div>
              </dl>
            </section>
            <p className="booking-review-disclosure">{t('serviceDetail.review.disclosure')}</p>
            {submitError ? <p className="booking-request-error booking-submit-error" role="alert">{submitError.attachmentsFailed ? t('serviceDetail.review.attachmentsFailed', { error: messageForError(submitError.error) }) : messageForError(submitError.error)}</p> : null}
          </div>
          <footer className="booking-request-actions">
            <button className="booking-request-secondary" type="button" onClick={() => setStep('booking')} disabled={submitStatus === 'submitting'}>{t('serviceDetail.review.backToEdit')}</button>
            <button className="booking-request-continue" type="button" onClick={submitRequest} disabled={submitStatus === 'submitting'}>
              {submitStatus === 'submitting' ? t('serviceDetail.review.submitting') : t('serviceDetail.review.submit')}
            </button>
          </footer>
        </div> : null}
      </div>
    </div>,
    document.body,
  );
}
