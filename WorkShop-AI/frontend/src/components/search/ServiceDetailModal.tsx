import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { supportApi } from '../../api/support';
import { serviceRequestsApi } from '../../api/serviceRequests';
import type { LocationsStatus } from '../../hooks/useLocations';
import type { Location, SearchResult } from '../../types/api';
import { formatMinorCurrency } from '../../utils/currency';
import { formatLocationLabel } from '../../utils/location';
import { messageForError } from '../../utils/errors';
import { buildServiceRequestPayload } from '../../utils/quoteRequest';
import { BookingRequestForm, type BookingRequestDraft } from '../booking/BookingRequestForm';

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
  service: SearchResult;
  locations: Location[];
  locationsStatus: LocationsStatus;
  onClose: () => void;
}

type ServiceModalStep = 'detail' | 'booking' | 'review' | 'message' | 'message-sent';

export function ServiceDetailModal({ service, locations, locationsStatus, onClose }: ServiceDetailModalProps) {
  const navigate = useNavigate();
  const modalRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const previousStepRef = useRef<ServiceModalStep>('detail');
  const [step, setStep] = useState<ServiceModalStep>('detail');
  const [messageBody, setMessageBody] = useState('');
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messageBusy, setMessageBusy] = useState(false);
  const [messageError, setMessageError] = useState('');
  const [submitStatus, setSubmitStatus] = useState<'idle' | 'submitting' | 'success' | 'error'>('idle');
  const [submitError, setSubmitError] = useState('');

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
  });
  const titleId = `service-${step}-title-${service.serviceId}`;
  const descriptionId = `service-detail-description-${service.serviceId}`;
  const tone = categoryStyles[service.categoryName] ?? 'sage';
  const formattedPrice = formatMinorCurrency(service.priceMinor, service.currency);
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

  const sendMessage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const body = messageBody.trim();
    if (!body) {
      setMessageError('Enter a message before sending.');
      return;
    }
    setMessageBusy(true);
    setMessageError('');
    try {
      let currentConversationId = conversationId;
      if (!currentConversationId) {
        const { conversation } = await supportApi.createConversation(service.providerId);
        currentConversationId = conversation.id;
        setConversationId(conversation.id);
      }
      await supportApi.sendMessage(currentConversationId, body);
      setStep('message-sent');
    } catch (error) {
      setMessageError(messageForError(error));
    } finally {
      setMessageBusy(false);
    }
  };

  const submitRequest = async () => {
    if (submitStatus === 'submitting') return;

    setSubmitStatus('submitting');
    setSubmitError('');
    try {
      const payload = buildServiceRequestPayload(service, draft);
      const { serviceRequest } = await serviceRequestsApi.create(payload);
      setSubmitStatus('success');
      navigate(`/customer/requests/${serviceRequest.id}`, {
        replace: true,
        state: { successMessage: 'Service request submitted successfully.' },
      });
    } catch (error) {
      setSubmitStatus('error');
      setSubmitError(messageForError(error));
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
        <button ref={closeRef} className="service-detail-close" type="button" aria-label="Close service dialog" onClick={onClose}>×</button>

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
                {service.ratingCount > 0
                  ? <span className="service-detail-rating" aria-label={`Rated ${service.ratingAverage.toFixed(1)} out of 5 from ${service.ratingCount} reviews`}><span aria-hidden="true">★</span> {service.ratingAverage.toFixed(1)} ({service.ratingCount} reviews)</span>
                  : <span className="service-detail-rating service-detail-rating--empty">No ratings yet</span>}
                {service.verificationStatus === 'verified' ? <span className="service-detail-verified"><span aria-hidden="true">✓</span> Verified</span> : null}
                {service.distanceKm !== null ? <span>{service.distanceKm.toFixed(1)} km away</span> : null}
              </div>
            </div>
          </header>

          <section className="service-detail-section">
            <p className="search-eyebrow">About this service</p>
            <h3>What this service includes</h3>
            <p className="service-detail-description" id={descriptionId}>{service.description}</p>
          </section>

          <section className="service-detail-section">
            <p className="search-eyebrow">Service information</p>
            <h3>At a glance</h3>
            <dl className="service-detail-info-grid">
              <div><dt>Category</dt><dd>{service.categoryName}</dd></div>
              <div><dt>Provider</dt><dd>{service.businessName}</dd></div>
              <div><dt>Listed price</dt><dd>{formattedPrice}</dd></div>
              {service.distanceKm !== null ? <div><dt>Distance</dt><dd>{service.distanceKm.toFixed(1)} km away</dd></div> : null}
            </dl>
          </section>
        </div>

          <footer className="service-detail-footer">
            <div className="service-detail-price"><span>Listed price</span><strong>{formattedPrice}</strong></div>
            <button className="service-detail-message-button" type="button" onClick={() => setStep('message')}>Message</button>
            <button className="service-detail-booking-button" type="button" onClick={() => setStep('booking')}>Request a Quote</button>
          </footer></> : null}

        {step === 'message' ? <form className="service-message-step" onSubmit={sendMessage}>
          <div className="service-message-content">
            <button className="booking-request-back" type="button" onClick={() => setStep('detail')}><span aria-hidden="true">←</span> Back to service details</button>
            <p className="search-eyebrow">Message provider</p>
            <h2 id={titleId} data-service-modal-step-heading tabIndex={-1}>Message {service.businessName}</h2>
            <p>Introduce yourself and briefly explain what you need. A conversation will be created when you send the message.</p>
            <label className="service-message-field" htmlFor={`provider-message-${service.serviceId}`}>
              <span>Your message</span>
              <textarea
                id={`provider-message-${service.serviceId}`}
                rows={7}
                maxLength={5000}
                value={messageBody}
                onChange={(event) => { setMessageBody(event.target.value); setMessageError(''); }}
                placeholder={`Hi ${service.businessName}, I would like to ask about ${service.title}.`}
                disabled={messageBusy}
              />
              <small>{messageBody.length}/5000</small>
            </label>
            {messageError ? <p className="booking-request-error" role="alert">{messageError}</p> : null}
          </div>
          <footer className="booking-request-actions">
            <button className="booking-request-secondary" type="button" onClick={() => setStep('detail')} disabled={messageBusy}>Cancel</button>
            <button className="booking-request-continue" type="submit" disabled={messageBusy}>{messageBusy ? 'Sending…' : 'Send message'}</button>
          </footer>
        </form> : null}

        {step === 'message-sent' ? <div className="service-message-step">
          <div className="service-message-success">
            <span aria-hidden="true">✓</span>
            <p className="search-eyebrow">Message sent</p>
            <h2 id={titleId} data-service-modal-step-heading tabIndex={-1}>Conversation started</h2>
            <p>Your message was sent to {service.businessName}.</p>
            <button className="service-detail-booking-button" type="button" onClick={onClose}>Done</button>
          </div>
        </div> : null}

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
              <button className="booking-request-back" type="button" onClick={() => setStep('booking')}><span aria-hidden="true">←</span> Back to edit</button>
              <p className="search-eyebrow">Review</p>
              <h2 id={titleId} data-service-modal-step-heading tabIndex={-1}>Review your request</h2>
              <p>Confirm the details below before submitting your service request.</p>
            </header>

            <section className="booking-request-summary" aria-label="Selected service">
              <div><span>{service.categoryName}</span><h3>{service.title}</h3><p>{service.businessName}</p></div>
              <div className="booking-request-listed-price"><span>Listed price</span><strong>{formattedPrice}</strong></div>
            </section>

            <section className="booking-review-card" aria-label="Quote request details">
              <dl>
                <div>
                  <dt>Service needed</dt>
                  <dd>{draft.rawQuery}</dd>
                </div>
                <div>
                  <dt>Preferred date</dt>
                  <dd>{new Date(`${draft.preferredDate}T00:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</dd>
                </div>
                <div><dt>Preferred time</dt><dd>{draft.preferredStartTime}–{draft.preferredEndTime}</dd></div>
                <div>
                  <dt>Service location</dt>
                  <dd>{selectedBookingLocation ? formatLocationLabel(selectedBookingLocation) : 'Location unavailable'}</dd>
                </div>

                <div>
                  <dt>Additional details</dt>
                  <dd>{draft.description.trim() || 'None provided'}</dd>
                </div>
                <div>
                  <dt>Budget</dt>
                  <dd>
                    {draft.budgetMin || draft.budgetMax
                      ? `${service.currency} ${draft.budgetMin || '0'} – ${draft.budgetMax || 'No maximum'
                      }`
                      : 'Not specified'}
                  </dd>
                </div>
                <div><dt>Urgency</dt><dd className="capitalize">{draft.urgency}</dd></div>
              </dl>
            </section>
            <p className="booking-review-disclosure">This request will be available to eligible providers. It is not sent exclusively to the provider shown above.</p>
            {submitError ? <p className="booking-request-error booking-submit-error" role="alert">{submitError}</p> : null}
          </div>
          <footer className="booking-request-actions">
            <button className="booking-request-secondary" type="button" onClick={() => setStep('booking')} disabled={submitStatus === 'submitting'}>Back to edit</button>
            <button className="booking-request-continue" type="button" onClick={submitRequest} disabled={submitStatus === 'submitting'}>
              {submitStatus === 'submitting' ? 'Submitting…' : 'Submit Request'}
            </button>
          </footer>
        </div> : null}
      </div>
    </div>,
    document.body,
  );
}
