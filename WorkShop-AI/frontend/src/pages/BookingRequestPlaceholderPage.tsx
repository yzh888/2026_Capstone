import { Link, useLocation, useSearchParams } from 'react-router-dom';
import '../search.css';

interface BookingEntryState {
  serviceTitle?: string;
  returnTo?: string;
}

export function BookingRequestPlaceholderPage() {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const state = location.state as BookingEntryState | null;
  const serviceId = searchParams.get('serviceId');

  return <main className="booking-entry-page">
    <section className="booking-entry-card">
      <p className="search-eyebrow">Booking entry</p>
      <h1>Request Booking</h1>
      {state?.serviceTitle ? <p className="booking-entry-service">Service: <strong>{state.serviceTitle}</strong></p> : null}
      {serviceId ? <p className="booking-entry-reference">Service reference: {serviceId}</p> : null}
      <p>The booking request form will be implemented in the next step. No booking has been submitted.</p>
      <Link to={state?.returnTo ?? '/search/results'}>Return to search results</Link>
    </section>
  </main>;
}
