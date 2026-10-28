import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import i18n, { formatLocale } from '../i18n';
import { useAuth } from '../auth/AuthContext';
import { categoriesApi } from '../api/categories';
import { locationsApi } from '../api/locations';
import { serviceRequestsApi } from '../api/serviceRequests';
import type { Category, Location, Pagination, ServiceRequest, ServiceRequestStatus } from '../types/api';
import { formatMinorCurrency } from '../utils/currency';
import { userMessageText, type UserMessage } from '../utils/errors';
import { formatLocationLabel } from '../utils/location';
import { categoryLabel } from '../utils/category';
import { CustomerActivityHeader } from '../components/CustomerActivityHeader';
import { ServiceThumbnail } from '../components/ServiceThumbnail';
import { useServiceImages } from '../hooks/useServiceImages';

const PAGE_SIZE = 10;
const requestFilters = [
  { status: 'open', label: 'filterAvailable' },
  { status: 'quoted', label: 'filterQuoted' },
  { status: 'closed', label: 'filterClosed' },
] as const satisfies ReadonlyArray<{ status: ServiceRequestStatus; label: string }>;

function formatBudget(request: ServiceRequest) {
  if (request.budgetMinMinor == null && request.budgetMaxMinor == null) return i18n.t('requests.shared.notSpecified');
  if (request.budgetMinMinor != null && request.budgetMaxMinor != null) {
    return `${formatMinorCurrency(request.budgetMinMinor, request.currency)} – ${formatMinorCurrency(request.budgetMaxMinor, request.currency)}`;
  }
  if (request.budgetMinMinor != null) return i18n.t('requests.shared.budgetFrom', { amount: formatMinorCurrency(request.budgetMinMinor, request.currency) });
  return i18n.t('requests.shared.budgetUpTo', { amount: formatMinorCurrency(request.budgetMaxMinor!, request.currency) });
}

function formatSchedule(request: ServiceRequest) {
  if (!request.preferredStartAt) return i18n.t('requests.shared.flexible');
  const start = new Date(request.preferredStartAt);
  const date = start.toLocaleDateString(formatLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
  const startTime = start.toLocaleTimeString(formatLocale(), { hour: '2-digit', minute: '2-digit' });
  if (!request.preferredEndAt) return `${date}, ${startTime}`;
  const endTime = new Date(request.preferredEndAt).toLocaleTimeString(formatLocale(), { hour: '2-digit', minute: '2-digit' });
  return `${date}, ${startTime}–${endTime}`;
}

export function CustomerRequestsPage() {
  const { user } = useAuth();
  const { t } = useTranslation();
  if (user?.roles.some((role) => role === 'provider' || role === 'admin')) {
    return <main className="request-page"><div className="request-shell"><CustomerActivityHeader />
      <section className="request-state" role="status"><h2>{t('requests.customerList.dualRoleTitle')}</h2>
      <p>{t('requests.customerList.dualRoleBody')}</p>
      <Link to="/customer/search">{t('requests.customerList.findService')}</Link></section></div></main>;
  }
  return user ? <CustomerRequestList key={user.id} /> : null;
}

function CustomerRequestList() {
  const { t } = useTranslation();
  const [page, setPage] = useState(1);
  const [filterStatus, setFilterStatus] = useState<ServiceRequestStatus>('open');
  const [reloadKey, setReloadKey] = useState(0);
  const [requests, setRequests] = useState<ServiceRequest[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<UserMessage | null>(null);

  useEffect(() => {
    let active = true;
    setStatus('loading');
    setError(null);
    Promise.all([
      serviceRequestsApi.list(page, PAGE_SIZE, filterStatus, 'booked'),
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
      setError({ error: caught });
      setStatus('error');
    });
    return () => { active = false; };
  }, [page, reloadKey, filterStatus]);

  const categoriesById = useMemo(() => new Map(categories.map((category) => [category.id, category])), [categories]);
  const locationNames = useMemo(() => new Map(locations.map((location) => [location.id, formatLocationLabel(location)])), [locations]);
  const serviceImages = useServiceImages(requests);
  const requestCategoryLabel = (request: ServiceRequest) => {
    const category = request.categoryId ? categoriesById.get(request.categoryId) : undefined;
    return category ? categoryLabel(category.name, category.slug) : undefined;
  };

  return <main className="request-page">
    <div className="request-shell">
      <CustomerActivityHeader action={<Link className="primary-action" to="/customer/search">{t('requests.customerList.findService')}</Link>} />

      <nav className="request-filter-tabs" aria-label={t('requests.providerList.filterLabel')}>
        {requestFilters.map((requestFilter) => (
          <button
            type="button"
            className={filterStatus === requestFilter.status ? 'active' : ''}
            key={requestFilter.status}
            onClick={() => {
              setFilterStatus(requestFilter.status);
              setPage(1);
            }}
          >
            {t(`requests.providerList.${requestFilter.label}`)}
          </button>
        ))}
      </nav>

      {status === 'loading' ? <section className="request-state" aria-live="polite">{t('requests.customerList.loading')}</section> : null}
      {status === 'error' ? <section className="request-state request-state--error" role="alert">
        <h2>{t('requests.customerList.loadError')}</h2><p>{error && userMessageText(error)}</p><button className="secondary-action" type="button" onClick={() => setReloadKey((current) => current + 1)}>{t('requests.shared.tryAgain')}</button>
      </section> : null}
      {status === 'ready' && requests.length === 0 ? <section className="request-state">
        <span className="request-state-icon" aria-hidden="true">Q</span>
        <h2>{filterStatus ? t('requests.customerList.noMatchTitle') : pagination?.total === 0 ? t('requests.customerList.emptyTitle') : t('requests.customerList.emptyPageTitle')}</h2>
        <p>{filterStatus ? t('requests.customerList.noMatchBody') : pagination?.total === 0 ? t('requests.customerList.emptyBody') : t('requests.customerList.emptyPageBody')}</p>
        {!filterStatus && <Link className="primary-action" to="/customer/search">{t('requests.customerList.searchServices')}</Link>}
      </section> : null}

      {status === 'ready' && requests.length > 0 ? <>
        <div className="request-list">
          {requests.map((request) => <article className="request-card" key={request.id}><div className="service-card-layout">
            <ServiceThumbnail imageUrl={request.serviceId ? serviceImages.get(request.serviceId) : undefined} label={request.rawQuery} />
            <div className="service-card-content"><div className="request-card-top">
              <div>
                <p>{requestCategoryLabel(request) ?? t('requests.shared.serviceRequest')}</p>
                <h2><Link to={`/customer/requests/${request.id}`}>{request.rawQuery}</Link></h2>
              </div>
              <div className="provider-request-statuses"><span className={`status-chip ${request.status}`}>{t(`requests.requestStatus.${request.status}`)}</span>{request.providerResponseStatus && request.providerResponseStatus !== 'pending' ? <span className={`status-chip ${request.providerResponseStatus === 'needs_information' ? 'needs-information' : request.providerResponseStatus}`}>{t(`requests.providerResponseStatus.${request.providerResponseStatus}`)}</span> : null}</div>
            </div>
            <dl className="request-card-facts">
              <div><dt>{t('requests.shared.location')}</dt><dd>{locationNames.get(request.locationId) ?? t('requests.shared.locationUnavailable')}</dd></div>
              <div><dt>{t('requests.shared.preferredTime')}</dt><dd>{formatSchedule(request)}</dd></div>
              <div><dt>{t('requests.shared.budget')}</dt><dd>{formatBudget(request)}</dd></div>
              <div><dt>{t('requests.shared.urgency')}</dt><dd className="capitalize">{t(`requests.urgency.${request.urgency}`)}</dd></div>
            </dl>
            <footer><span>{t('requests.shared.created', { date: new Date(request.createdAt).toLocaleDateString(formatLocale()) })}</span><Link to={`/customer/requests/${request.id}`}>{t('requests.customerList.viewRequest')}</Link></footer>
            </div></div></article>)}
        </div>
        {pagination && pagination.totalPages > 1 ? <nav className="request-pagination" aria-label={t('requests.shared.requestPages')}>
          <button type="button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>{t('requests.shared.previous')}</button>
          <span>{t('requests.shared.pageOf', { page: pagination.page, total: pagination.totalPages })}</span>
          <button type="button" disabled={page >= pagination.totalPages} onClick={() => setPage((current) => current + 1)}>{t('requests.shared.next')}</button>
        </nav> : null}
      </> : null}
    </div>
  </main>;
}
