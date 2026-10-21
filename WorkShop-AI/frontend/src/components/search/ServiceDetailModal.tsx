import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { serviceRequestsApi } from '../../api/serviceRequests';
import type { LocationsStatus } from '../../hooks/useLocations';
import type { Location } from '../../types/api';
import type { ServicePresentation } from '../../types/servicePresentation';
import { formatMinorCurrencyExact } from '../../utils/currency';
import { formatLocationLabel } from '../../utils/location';
import { messageForError } from '../../utils/errors';
import { buildServiceRequestPayload } from '../../utils/quoteRequest';
import { ApiError } from '../../api/client';
import { createQuoteSubmission } from '../../utils/quoteSubmission';
import { formatPreference, WINDOW_HINT, preferenceErrors } from '../../utils/quotePreference';
import { BookingRequestForm, validateQuoteRequestDraft, type BookingRequestDraft } from '../booking/BookingRequestForm';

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

export function ServiceDetailModal(props: ServiceDetailModalProps) {
  return <ServiceDetailModalContent key={`${props.service.serviceId}-${props.service.providerId}`} {...props} />;
}

function ServiceDetailModalContent({ service, locations, locationsStatus, onClose, initialStep = 'detail' }: ServiceDetailModalProps) {
  const navigate = useNavigate();
  const openerRef = useRef(document.activeElement as HTMLElement | null);
  const modalRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const previousStepRef = useRef<ServiceModalStep>('detail');
  const [step, setStep] = useState<ServiceModalStep>(initialStep);
  const [submitStatus, setSubmitStatus] = useState<'idle' | 'submitting' | 'success' | 'error'>('idle');
  const [submitError, setSubmitError] = useState('');
  const submission = useRef(createQuoteSubmission(serviceRequestsApi.create, serviceRequestsApi.uploadAttachment));
  const [draft, setDraft] = useState<BookingRequestDraft>({
    serviceId: service.serviceId, providerId: service.providerId,
    preferredDate: '', preferredWindow: '', locationId: '', urgency: 'normal', attachments: [],
  });
  const editDraft = (next: BookingRequestDraft) => {
    if (!submission.current.edit()) return;
    setDraft(next);
    setSubmitError('');
  };
  const editLocked = submission.current.locked || submitStatus === 'submitting';
  const titleId = `service-${step}-title-${service.serviceId}`;
  const descriptionId = `service-detail-description-${service.serviceId}`;
  const tone = categoryStyles[service.categoryName] ?? 'sage';
  const formattedPrice = formatMinorCurrencyExact(service.priceMinor, service.currency);
  const selectedBookingLocation = locations.find((location) => location.id === draft.locationId);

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
        setSubmitError('Your preferred window is no longer valid. Choose another window.');
        setStep('booking');
      }
    };
    window.addEventListener('focus', revalidate);
    document.addEventListener('visibilitychange', revalidate);
    return () => { window.removeEventListener('focus', revalidate); document.removeEventListener('visibilitychange', revalidate); };
  }, [draft]);

  const submitRequest = async () => {
    if (submission.current.busy) return;
    if (!submission.current.locked) {
      const errors = validateQuoteRequestDraft(draft, locations, service);
      if (Object.keys(errors).length) {
        setSubmitError(Object.values(errors)[0] || 'Check the request details.');
        setStep('booking');
        return;
      }
    }
    setSubmitStatus('submitting');
    setSubmitError('');
    try {
      const request = await submission.current.submit(() => buildServiceRequestPayload(service, draft), draft.attachments ?? []);
      if (!request) return;
      setSubmitStatus('success');
      navigate(`/customer/requests/${request.id}`, { replace: true, state: { successMessage: 'Service request submitted successfully.' } });
    } catch (error) {
      setSubmitStatus('error');
      const detail = error instanceof Error ? error.message : messageForError(error);
      const cooldown = error instanceof ApiError && error.status === 429 ? ' Wait for the Retry-After cooldown, then retry manually.' : '';
      setSubmitError(submission.current.createdId
        ? `Your request was submitted. ${detail} Retry to upload only the remaining attachments.`
        : submission.current.locked ? `${detail} The creation result is unconfirmed. Retry this unchanged submission to recover it safely.`
          : `${detail}${cooldown}`);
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
        <button ref={closeRef} className="service-detail-close" type="button" aria-label="Close service dialog" disabled={submitStatus === 'submitting'} onClick={() => { if (!submission.current.busy) onClose(); }}>×</button>

        {step === 'detail' ? <><div className="service-detail-scroll">
          <header className="service-detail-hero">
            <div className={`service-detail-visual service-detail-visual--${tone}`} aria-hidden="true">
              <span>{categoryMark(service.categoryName)}</span>
              <small>{service.categoryName}</small>
            </div>
            <div className="service-detail-identity">
              <p className="service-detail-category">{service.categoryName}</p>
              <h2 id={titleId} data-service-modal-step-heading tabIndex={-1}>{service.title}</h2>
              <div className="service-detail-provider-row">
                <p className="service-detail-provider">Provided by <strong>{service.businessName}</strong></p>
                <Link className="service-detail-profile-link" to={`/providers/${service.providerId}`}>View profile</Link>
              </div>
              <div className="service-detail-meta">
                {service.ratingCount > 0 && service.ratingAverage != null
                  ? <span className="service-detail-rating" aria-label={`Rated ${service.ratingAverage.toFixed(1)} out of 5 from ${service.ratingCount} reviews`}><span aria-hidden="true">★</span> {service.ratingAverage.toFixed(1)} ({service.ratingCount} reviews)</span>
                  : <span className="service-detail-rating service-detail-rating--empty">{service.ratingCount === 0 ? 'No ratings yet' : 'Rating unavailable'}</span>}
                {service.verificationStatus === 'verified' ? <span className="service-detail-verified"><span aria-hidden="true">✓</span> Verified</span> : null}
                {service.distanceKm != null ? <span>{service.distanceKm.toFixed(1)} km {service.distanceBasis === 'service_area_centre' ? 'to service-area centre' : 'away'}</span> : null}
              </div>
            </div>
          </header>

          <section className="service-detail-section">
            <p className="search-eyebrow">About this service</p>
            <h3>What this service includes</h3>
            <p className="service-detail-description" id={descriptionId}>{service.description || 'Ask the provider for service details and a quote.'}</p>
          </section>

          <section className="service-detail-section">
            <p className="search-eyebrow">Service information</p>
            <h3>At a glance</h3>
            <dl className="service-detail-info-grid">
              <div><dt>Category</dt><dd>{service.categoryName}</dd></div>
              <div><dt>Provider</dt><dd>{service.businessName}</dd></div>
              <div><dt>Listed price</dt><dd>{formattedPrice}{service.referencePrice ? ' reference price — request a quote' : ''}</dd></div>
              {service.distanceKm != null ? <div><dt>{service.distanceBasis === 'service_area_centre' ? 'Distance to service-area centre' : 'Distance'}</dt><dd>{service.distanceKm.toFixed(1)} km {service.distanceBasis === 'service_area_centre' ? 'to service-area centre' : 'away'}</dd></div> : null}
            </dl>
          </section>
        </div>

          <footer className="service-detail-footer">
            <div className="service-detail-price"><span>Listed price</span><strong>{formattedPrice}{service.referencePrice ? ' reference price — request a quote' : ''}</strong></div>
            <button className="service-detail-message-button" type="button" onClick={() => { onClose(); navigate(`/customer/messages/new?providerId=${encodeURIComponent(service.providerId)}`); }}>Message</button>
            <button className="service-detail-booking-button" type="button" onClick={() => setStep('booking')}>Request a Quote</button>
          </footer></> : null}

        {step === 'booking' ? <BookingRequestForm
          service={service}
          locations={locations}
          locationsStatus={locationsStatus}
          draft={draft}
          submitError={submitError}
          headingId={titleId}
          onDraftChange={editDraft}
          onBack={() => setStep('detail')}
          onContinue={() => setStep('review')}
        /> : null}

        {step === 'review' ? <div className="booking-review-step">
          <div className="booking-review-scroll">
            <header className="booking-request-header">
              <button className="booking-request-back" type="button" disabled={editLocked} onClick={() => setStep('booking')}><span aria-hidden="true">←</span> Back to edit</button>
              <p className="search-eyebrow">Review</p>
              <h2 id={titleId} data-service-modal-step-heading tabIndex={-1}>Review your request</h2>
              <p>Confirm the details below before submitting your service request.</p>
            </header>

            <section className="booking-request-summary" aria-label="Selected service">
              <div><span>{service.categoryName}</span><h3>{service.title}</h3><p>{service.businessName}</p></div>
              <div className="booking-request-listed-price"><span>Listed price</span><strong>{formattedPrice}{service.referencePrice ? ' reference price — request a quote' : ''}</strong></div>
            </section>

            <section className="booking-review-card" aria-label="Quote request details">
              <dl>
                <div><dt>Preferred date and time window</dt><dd>{formatPreference(draft.preferredDate, draft.preferredWindow)}</dd></div>
                <div>
                  <dt>Service location</dt>
                  <dd>{selectedBookingLocation ? formatLocationLabel(selectedBookingLocation) : 'Location unavailable'}</dd>
                </div>

                <div><dt>Attachments</dt><dd>{draft.attachments?.length ? draft.attachments.map(file => file.name).join(', ') : 'None selected'}</dd></div>
                <div><dt>Urgency</dt><dd className="capitalize">{draft.urgency}</dd></div>
              </dl>
            </section>
            <p className="booking-review-disclosure">{WINDOW_HINT}</p>
            <p className="booking-review-disclosure">This request will be sent to the provider shown above.</p>
            {submitError ? <p className="booking-request-error booking-submit-error" role="alert">{submitError}</p> : null}
          </div>
          <footer className="booking-request-actions">
            <button className="booking-request-secondary" type="button" onClick={() => setStep('booking')} disabled={editLocked}>Back to edit</button>
            <button className="booking-request-continue" type="button" onClick={submitRequest} disabled={submitStatus === 'submitting'}>
              {submitStatus === 'submitting' ? 'Submitting…' : submitStatus === 'error' ? 'Retry submission' : 'Submit Request'}
            </button>
          </footer>
        </div> : null}
      </div>
    </div>,
    document.body,
  );
}
