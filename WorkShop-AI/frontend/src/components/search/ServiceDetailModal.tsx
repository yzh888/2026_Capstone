import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import type { SearchResult } from '../../types/api';
import { formatMinorCurrency } from '../../utils/currency';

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
  onClose: () => void;
  onRequestBooking: () => void;
}

export function ServiceDetailModal({ service, onClose, onRequestBooking }: ServiceDetailModalProps) {
  const modalRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = `service-detail-title-${service.serviceId}`;
  const descriptionId = `service-detail-description-${service.serviceId}`;
  const tone = categoryStyles[service.categoryName] ?? 'sage';
  const formattedPrice = formatMinorCurrency(service.priceMinor, service.currency);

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
      if (previousAriaHidden === null) root?.removeAttribute('aria-hidden');
      else root?.setAttribute('aria-hidden', previousAriaHidden);
    };
  }, [onClose]);

  const keepFocusInside = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Tab' && document.activeElement === document.body) {
      event.preventDefault();
      closeRef.current?.focus();
    }
  };

  const closeFromOverlay = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) onClose();
  };

  return createPortal(
    <div className="service-detail-overlay" onClick={closeFromOverlay}>
      <div
        className="service-detail-modal"
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
        onKeyDown={keepFocusInside}
      >
        <button ref={closeRef} className="service-detail-close" type="button" aria-label="Close service details" onClick={onClose}>×</button>

        <div className="service-detail-scroll">
          <header className="service-detail-hero">
            <div className={`service-detail-visual service-detail-visual--${tone}`} aria-hidden="true">
              <span>{categoryMark(service.categoryName)}</span>
              <small>{service.categoryName}</small>
            </div>
            <div className="service-detail-identity">
              <p className="service-detail-category">{service.categoryName}</p>
              <h2 id={titleId}>{service.title}</h2>
              <p className="service-detail-provider">Provided by <strong>{service.businessName}</strong></p>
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
          <button className="service-detail-booking-button" type="button" onClick={onRequestBooking}>Request Booking</button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
