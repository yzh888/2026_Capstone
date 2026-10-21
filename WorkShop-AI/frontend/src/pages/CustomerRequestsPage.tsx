import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { categoriesApi } from '../api/categories';
import { locationsApi } from '../api/locations';
import { serviceRequestsApi } from '../api/serviceRequests';
import type { Category, Location, Pagination, ServiceRequest, ServiceRequestStatus } from '../types/api';
import { formatMinorCurrency } from '../utils/currency';
import { messageForError } from '../utils/errors';
import { formatLocationLabel } from '../utils/location';
import { CustomerActivityHeader } from '../components/CustomerActivityHeader';
import { ServiceThumbnail } from '../components/ServiceThumbnail';
import { useServiceImages } from '../hooks/useServiceImages';

const PAGE_SIZE = 10;
const requestStatuses: ServiceRequestStatus[] = ['draft', 'open', 'matched', 'quoted', 'cancelled', 'closed'];
const requestStatusLabels: Record<ServiceRequestStatus, string> = {
  draft: 'Draft',
  open: 'Open',
  matched: 'Matched',
  quoted: 'Quoted',
  booked: 'Booked',
  cancelled: 'Cancelled',
  closed: 'Closed',
};

function formatBudget(request: ServiceRequest) {
  if (request.budgetMinMinor == null && request.budgetMaxMinor == null) return 'Not specified';
  if (request.budgetMinMinor != null && request.budgetMaxMinor != null) {
    return `${formatMinorCurrency(request.budgetMinMinor, request.currency)} – ${formatMinorCurrency(request.budgetMaxMinor, request.currency)}`;
  }
  if (request.budgetMinMinor != null) return `From ${formatMinorCurrency(request.budgetMinMinor, request.currency)}`;
  return `Up to ${formatMinorCurrency(request.budgetMaxMinor!, request.currency)}`;
}

function formatSchedule(request: ServiceRequest) {
  if (!request.preferredStartAt) return 'Flexible';
  const start = new Date(request.preferredStartAt);
  const date = start.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const startTime = start.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  if (!request.preferredEndAt) return `${date}, ${startTime}`;
  const endTime = new Date(request.preferredEndAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  return `${date}, ${startTime}–${endTime}`;
}

export function CustomerRequestsPage() {
  const { user } = useAuth();
  if (user?.roles.some((role) => role === 'provider' || role === 'admin')) {
    return <main className="request-page"><div className="request-shell"><CustomerActivityHeader />
      <section className="request-state" role="status"><h2>Your request list is not available yet</h2>
      <p>Listing your own requests while using a dual-role account is awaiting an update. Existing requests are preserved.</p>
      <Link to="/customer/search">Find a service</Link></section></div></main>;
  }
  return <CustomerRequestList />;
}

function CustomerRequestList() {
  const [page, setPage] = useState(1);
  const [filterStatus, setFilterStatus] = useState<ServiceRequestStatus | ''>('');
  const [reloadKey, setReloadKey] = useState(0);
  const [requests, setRequests] = useState<ServiceRequest[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setStatus('loading');
    setError('');
    Promise.all([
      serviceRequestsApi.list(page, PAGE_SIZE, filterStatus || undefined, 'booked'),
      categoriesApi.list(),
      locationsApi.list(),
    ]).then(([requestResponse, categoryResponse, locationResponse]) => {
      if (!active) return;
      setRequests(requestResponse.serviceRequests);
      setPagination(requestResponse.pagination);
      setCategories(categoryResponse.categories);
      setLocations(locationResponse.locations);
      setStatus('ready');
    }).catch((caught) => {
      if (!active) return;
      setError(messageForError(caught));
      setStatus('error');
    });
    return () => { active = false; };
  }, [page, reloadKey, filterStatus]);

  const categoryNames = useMemo(() => new Map(categories.map((category) => [category.id, category.name])), [categories]);
  const locationNames = useMemo(() => new Map(locations.map((location) => [location.id, formatLocationLabel(location)])), [locations]);
  const serviceImages = useServiceImages(requests);

  return <main className="request-page">
    <div className="request-shell">
      <CustomerActivityHeader action={<Link className="primary-action" to="/customer/search">Find a service</Link>} />

      <div className="booking-toolbar">
        <label>Status<select value={filterStatus} onChange={(event) => { setFilterStatus(event.target.value as ServiceRequestStatus | ''); setPage(1); }}>
          <option value="">All statuses</option>
          {requestStatuses.map((requestStatus) => <option value={requestStatus} key={requestStatus}>{requestStatusLabels[requestStatus]}</option>)}
        </select></label>
      </div>

      {status === 'loading' ? <section className="request-state" aria-live="polite">Loading your requests…</section> : null}
      {status === 'error' ? <section className="request-state request-state--error" role="alert">
        <h2>We couldn't load your requests</h2><p>{error}</p><button className="secondary-action" type="button" onClick={() => setReloadKey((current) => current + 1)}>Try again</button>
      </section> : null}
      {status === 'ready' && requests.length === 0 ? <section className="request-state">
        <span className="request-state-icon" aria-hidden="true">Q</span>
        <h2>{filterStatus ? 'No requests match this status' : 'No quote requests yet'}</h2>
        <p>{filterStatus ? 'Choose another status to see your requests.' : 'Search for a service and submit your first request.'}</p>
        {!filterStatus && <Link className="primary-action" to="/customer/search">Search services</Link>}
      </section> : null}

      {status === 'ready' && requests.length > 0 ? <>
        <div className="request-list">
          {requests.map((request) => <article className="request-card" key={request.id}><div className="service-card-layout">
            <ServiceThumbnail imageUrl={request.serviceId ? serviceImages.get(request.serviceId) : undefined} label={request.rawQuery} />
            <div className="service-card-content"><div className="request-card-top">
              <div>
                <p>{request.categoryId ? categoryNames.get(request.categoryId) ?? 'Service request' : 'Service request'}</p>
                <h2><Link to={`/customer/requests/${request.id}`}>{request.rawQuery}</Link></h2>
              </div>
              <div className="provider-request-statuses"><span className={`status-chip ${request.status}`}>{request.status}</span>{request.providerResponseStatus && request.providerResponseStatus !== 'pending' ? <span className={`status-chip ${request.providerResponseStatus === 'needs_information' ? 'needs-information' : request.providerResponseStatus}`}>{request.providerResponseStatus === 'needs_information' ? 'Information requested' : 'Declined'}</span> : null}</div>
            </div>
            <dl className="request-card-facts">
              <div><dt>Location</dt><dd>{locationNames.get(request.locationId) ?? 'Location unavailable'}</dd></div>
              <div><dt>Preferred time</dt><dd>{formatSchedule(request)}</dd></div>
              <div><dt>Budget</dt><dd>{formatBudget(request)}</dd></div>
              <div><dt>Urgency</dt><dd className="capitalize">{request.urgency}</dd></div>
            </dl>
            <footer><span>Created {new Date(request.createdAt).toLocaleDateString()}</span><Link to={`/customer/requests/${request.id}`}>View request →</Link></footer>
            </div></div></article>)}
        </div>
        {pagination && pagination.totalPages > 1 ? <nav className="request-pagination" aria-label="Request pages">
          <button type="button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Previous</button>
          <span>Page {pagination.page} of {pagination.totalPages}</span>
          <button type="button" disabled={page >= pagination.totalPages} onClick={() => setPage((current) => current + 1)}>Next</button>
        </nav> : null}
      </> : null}
    </div>
  </main>;
}
