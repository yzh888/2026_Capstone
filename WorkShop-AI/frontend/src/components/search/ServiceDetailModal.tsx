import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import { serviceRequestsApi } from '../../api/serviceRequests';
import { locationsApi } from '../../api/locations';
import type { LocationsStatus } from '../../hooks/useLocations';
import type { Location, LocationSuggestion, SearchLocation } from '../../types/api';
import type { ServicePresentation } from '../../types/servicePresentation';
import { formatMinorCurrencyExact } from '../../utils/currency';
import { formatLocationLabel } from '../../utils/location';
import { messageForError, userMessageText, type UserMessage } from '../../utils/errors';
import { buildServiceRequestPayload } from '../../utils/quoteRequest';
import { ApiError } from '../../api/client';
import { createQuoteSubmission } from '../../utils/quoteSubmission';
import { formatPreference, preferenceErrors } from '../../utils/quotePreference';
import { BookingRequestForm, formatOneDecimal, validateQuoteRequestDraft, type BookingRequestDraft } from '../booking/BookingRequestForm';
import { categoryLabel } from '../../utils/category';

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
// A failed submission keeps the original error so its text follows a language switch.
type SubmitMessage = UserMessage | { failure: unknown; stage: 'failed' | 'unconfirmed' | 'attachments' };

export function ServiceDetailModal(props: ServiceDetailModalProps) {
  return <ServiceDetailModalContent key={`${props.service.serviceId}-${props.service.providerId}`} {...props} />;
}

function ServiceDetailModalContent({ service, onClose, initialStep = 'detail' }: ServiceDetailModalProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const openerRef = useRef(document.activeElement as HTMLElement | null);
  const modalRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const previousStepRef = useRef<ServiceModalStep>('detail');
  const [step, setStep] = useState<ServiceModalStep>(initialStep);
  const [submitStatus, setSubmitStatus] = useState<'idle' | 'submitting' | 'success' | 'error'>('idle');
  const [submitError, setSubmitError] = useState<SubmitMessage | null>(null);
  const submission = useRef(createQuoteSubmission(serviceRequestsApi.create, serviceRequestsApi.uploadAttachment));
  const [draft, setDraft] = useState<BookingRequestDraft>({
    serviceId: service.serviceId, providerId: service.providerId,
    preferredDate: '', preferredWindow: '', locationId: '', urgency: 'normal', attachments: [],
  });
  const [locationValue, setLocationValue] = useState<SearchLocation | null>(null);
  const [selectedBookingLocation, setSelectedBookingLocation] = useState<Location | null>(null);
  const [resolvingLocation, setResolvingLocation] = useState(false);
  const [locationResolveError, setLocationResolveError] = useState('');
  const locationResolveController = useRef<AbortController | null>(null);
  const editDraft = (next: BookingRequestDraft) => {
    if (!submission.current.edit()) return;
    setDraft(next);
    setSubmitError(null);
  };
  const editLocked = submission.current.locked || submitStatus === 'submitting';
  const titleId = `service-${step}-title-${service.serviceId}`;
  const descriptionId = `service-detail-description-${service.serviceId}`;
  const tone = categoryStyles[service.categoryName] ?? 'sage';
  const formattedPrice = formatMinorCurrencyExact(service.priceMinor, service.currency);
  const categoryName = categoryLabel(service.categoryName);
  const submitErrorText = (message: SubmitMessage | null) => {
    if (!message) return '';
    if (!('failure' in message)) return userMessageText(message);
    const detail = messageForError(message.failure);
    if (message.stage === 'attachments') return t('serviceDetail.review.attachmentsFailed', { error: detail });
    if (message.stage === 'unconfirmed') return t('serviceDetail.review.unconfirmed', { error: detail });
    const cooldown = message.failure instanceof ApiError && message.failure.status === 429 ? t('serviceDetail.review.retryAfter') : '';
    return `${detail}${cooldown}`;
  };

  useEffect(() => {
    const opener = openerRef.current;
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
        if (!submission.current.busy) onClose();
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
      if (opener?.isConnected) opener.focus();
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
    if (event.target === event.currentTarget && !submission.current.busy) onClose();
  };

  useEffect(() => {
    const revalidate = () => {
      if (document.visibilityState === 'hidden' || submission.current.locked) return;
      if (draft.preferredWindow && Object.keys(preferenceErrors(draft.preferredDate, draft.preferredWindow)).length) {
        editDraft({ ...draft, preferredWindow: '' });
        setSubmitError({ key: 'serviceDetail.validation.windowInvalid' });
        setStep('booking');
      }
    };
    window.addEventListener('focus', revalidate);
    document.addEventListener('visibilitychange', revalidate);
    return () => { window.removeEventListener('focus', revalidate); document.removeEventListener('visibilitychange', revalidate); };
  }, [draft]);

  useEffect(() => () => locationResolveController.current?.abort(), []);

  const changeBookingLocation = (location: SearchLocation | null) => {
    locationResolveController.current?.abort();
    locationResolveController.current = null;
    setResolvingLocation(false);
    setLocationValue(location);
    setSelectedBookingLocation(null);
    setLocationResolveError('');
    setDraft(current => ({ ...current, locationId: '' }));
  };

  const resolveBookingLocation = async (suggestion: LocationSuggestion) => {
    locationResolveController.current?.abort();
    const controller = new AbortController();
    locationResolveController.current = controller;
    setResolvingLocation(true);
    setLocationResolveError('');
    try {
      const result = await locationsApi.resolve(suggestion.selectionToken, controller.signal);
      if (locationResolveController.current !== controller) return;
      setSelectedBookingLocation(result.location);
      setDraft(current => ({ ...current, locationId: result.location.id }));
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
      if (locationResolveController.current !== controller) return;
      setSelectedBookingLocation(null);
      setDraft(current => ({ ...current, locationId: '' }));
      setLocationResolveError(messageForError(error));
    } finally {
      if (locationResolveController.current === controller) {
        locationResolveController.current = null;
        setResolvingLocation(false);
      }
    }
  };

  const submitRequest = async () => {
    if (submission.current.busy) return;
    if (!submission.current.locked) {
      const errors = validateQuoteRequestDraft(draft, service);
      if (Object.keys(errors).length) {
        setSubmitError(Object.values(errors)[0] ?? { key: 'serviceDetail.validation.checkDetails' });
        setStep('booking');
        return;
      }
    }
    setSubmitStatus('submitting');
    setSubmitError(null);
    try {
      const request = await submission.current.submit(() => buildServiceRequestPayload(service, draft), draft.attachments ?? []);
      if (!request) return;
      setSubmitStatus('success');
      navigate(`/customer/requests/${request.id}`, { replace: true, state: { successMessage: { key: 'serviceDetail.review.submitted' } } });
    } catch (error) {
      setSubmitStatus('error');
      setSubmitError({
        failure: error,
        stage: submission.current.createdId ? 'attachments' : submission.current.locked ? 'unconfirmed' : 'failed',
      });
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
        <button ref={closeRef} className="service-detail-close" type="button" aria-label={t('serviceDetail.detail.closeDialog')} disabled={submitStatus === 'submitting'} onClick={() => { if (!submission.current.busy) onClose(); }}>×</button>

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
                {service.distanceKm != null ? <span>{t(service.distanceBasis === 'service_area_centre' ? 'serviceDetail.detail.kmToCentre' : 'serviceDetail.detail.kmAway', { distance: formatOneDecimal(service.distanceKm) })}</span> : null}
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
              <div><dt>{t('serviceDetail.summary.listedPrice')}</dt><dd>{service.referencePrice ? t('serviceDetail.summary.referencePrice', { price: formattedPrice }) : formattedPrice}</dd></div>
              {service.distanceKm != null ? <div><dt>{t(service.distanceBasis === 'service_area_centre' ? 'serviceDetail.detail.distanceToCentre' : 'serviceDetail.detail.distance')}</dt><dd>{t(service.distanceBasis === 'service_area_centre' ? 'serviceDetail.detail.kmToCentre' : 'serviceDetail.detail.kmAway', { distance: formatOneDecimal(service.distanceKm) })}</dd></div> : null}
            </dl>
          </section>
        </div>

          <footer className="service-detail-footer">
            <div className="service-detail-price"><span>{t('serviceDetail.summary.listedPrice')}</span><strong>{service.referencePrice ? t('serviceDetail.summary.referencePrice', { price: formattedPrice }) : formattedPrice}</strong></div>
            <button className="service-detail-message-button" type="button" onClick={() => { onClose(); navigate(`/customer/messages/new?providerId=${encodeURIComponent(service.providerId)}`); }}>{t('serviceDetail.detail.message')}</button>
            <button className="service-detail-booking-button" type="button" onClick={() => setStep('booking')}>{t('serviceDetail.detail.requestQuote')}</button>
          </footer></> : null}

        {step === 'booking' ? <BookingRequestForm
          service={service}
          draft={draft}
          locationValue={locationValue}
          resolvedLocation={selectedBookingLocation}
          resolvingLocation={resolvingLocation}
          locationResolveError={locationResolveError}
          submitError={submitErrorText(submitError)}
          headingId={titleId}
          onDraftChange={editDraft}
          onLocationChange={changeBookingLocation}
          onLocationSelect={resolveBookingLocation}
          onBack={() => setStep('detail')}
          onContinue={() => setStep('review')}
        /> : null}

        {step === 'review' ? <div className="booking-review-step">
          <div className="booking-review-scroll">
            <header className="booking-request-header">
              <button className="booking-request-back" type="button" disabled={editLocked} onClick={() => setStep('booking')}><span aria-hidden="true">←</span> {t('serviceDetail.review.backToEdit')}</button>
              <p className="search-eyebrow">{t('serviceDetail.review.eyebrow')}</p>
              <h2 id={titleId} data-service-modal-step-heading tabIndex={-1}>{t('serviceDetail.review.title')}</h2>
              <p>{t('serviceDetail.review.intro')}</p>
            </header>

            <section className="booking-request-summary" aria-label={t('serviceDetail.summary.selectedService')}>
              <div><span>{categoryName}</span><h3>{service.title}</h3><p>{service.businessName}</p></div>
              <div className="booking-request-listed-price"><span>{t('serviceDetail.summary.listedPrice')}</span><strong>{service.referencePrice ? t('serviceDetail.summary.referencePrice', { price: formattedPrice }) : formattedPrice}</strong></div>
            </section>

            <section className="booking-review-card" aria-label={t('serviceDetail.review.detailsLabel')}>
              <dl>
                <div><dt>{t('serviceDetail.review.preferredWindow')}</dt><dd>{formatPreference(draft.preferredDate, draft.preferredWindow)}</dd></div>
                <div>
                  <dt>{t('serviceDetail.review.serviceLocation')}</dt>
                  <dd>{selectedBookingLocation ? selectedBookingLocation.address || formatLocationLabel(selectedBookingLocation) : t('serviceDetail.review.locationUnavailable')}</dd>
                </div>

                <div><dt>{t('serviceDetail.review.attachments')}</dt><dd>{draft.attachments?.length ? draft.attachments.map(file => file.name).join(', ') : t('serviceDetail.review.noneSelected')}</dd></div>
                <div><dt>{t('serviceDetail.review.urgency')}</dt><dd className="capitalize">{t(`serviceDetail.urgency.${draft.urgency}`)}</dd></div>
              </dl>
            </section>
            <p className="booking-review-disclosure">{t('serviceDetail.form.windowHint')}</p>
            <p className="booking-review-disclosure">{t('serviceDetail.review.disclosure')}</p>
            {submitError ? <p className="booking-request-error booking-submit-error" role="alert">{submitErrorText(submitError)}</p> : null}
          </div>
          <footer className="booking-request-actions">
            <button className="booking-request-secondary" type="button" onClick={() => setStep('booking')} disabled={editLocked}>{t('serviceDetail.review.backToEdit')}</button>
            <button className="booking-request-continue" type="button" onClick={submitRequest} disabled={submitStatus === 'submitting'}>
              {submitStatus === 'submitting' ? t('serviceDetail.review.submitting') : submitStatus === 'error' ? t('serviceDetail.review.retrySubmission') : t('serviceDetail.review.submit')}
            </button>
          </footer>
        </div> : null}
      </div>
    </div>,
    document.body,
  );
}
