import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { providerApi } from '../api/provider';
import { paymentsApi } from '../api/payments';
import { useAuth } from '../auth/AuthContext';
import type { Credential, Pagination, Payment, PaymentStatus, ProviderProfile, Service, ServiceStatus } from '../types/api';
import { formatMinorCurrency } from '../utils/currency';
import { messageForError } from '../utils/errors';

const EMPTY_PAGE: Pagination = { page: 1, limit: 20, total: 0, totalPages: 1 };

function pageFrom(value: string | null) {
  const page = Number(value);
  return Number.isInteger(page) && page > 0 ? page : 1;
}

function readable(value: string) {
  return value.replace(/_/g, ' ');
}

function formatDate(value: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? '—' : new Intl.DateTimeFormat('en-AU', { dateStyle: 'medium' }).format(date);
}

function shortId(value: string) {
  return value.length > 12 ? `${value.slice(0, 8)}…` : value;
}

function PageHeader({ eyebrow, title, copy }: { eyebrow: string; title: string; copy: string }) {
  return <header className="admin-page-header"><div><p className="admin-kicker">{eyebrow}</p><h1>{title}</h1><p>{copy}</p></div></header>;
}

function PageState({ loading, error, empty, children }: { loading: boolean; error: string; empty: boolean; children: React.ReactNode }) {
  if (loading) return <div className="admin-state" role="status">Loading current records…</div>;
  if (error) return <div className="admin-state admin-state--error" role="alert">{error}</div>;
  if (empty) return <div className="admin-state">No records match the current filter.</div>;
  return <>{children}</>;
}

function Pager({ pagination, onPage }: { pagination: Pagination; onPage: (page: number) => void }) {
  if (pagination.totalPages <= 1) return null;
  return <nav className="admin-pagination" aria-label="Pagination">
    <button type="button" disabled={pagination.page <= 1} onClick={() => onPage(pagination.page - 1)}>Previous</button>
    <span>Page {pagination.page} of {pagination.totalPages}</span>
    <button type="button" disabled={pagination.page >= pagination.totalPages} onClick={() => onPage(pagination.page + 1)}>Next</button>
  </nav>;
}

function StatusChip({ status, tone = status }: { status: string; tone?: string }) {
  return <span className={`status-chip ${tone}`}>{readable(status)}</span>;
}

export function AdminProvidersPage() {
  const [search, setSearch] = useSearchParams();
  const page = pageFrom(search.get('page'));
  const status = search.get('status') || '';
  const [providers, setProviders] = useState<ProviderProfile[]>([]);
  const [pagination, setPagination] = useState(EMPTY_PAGE);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError('');
    void providerApi.listProfiles({ page, limit: 20, verificationStatus: status || undefined, signal: controller.signal })
      .then((response) => { setProviders(response.providers); setPagination(response.pagination); })
      .catch((caught) => { if (!controller.signal.aborted) setError(messageForError(caught)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [page, status]);

  const update = (nextStatus: string) => {
    const next = new URLSearchParams();
    if (nextStatus) next.set('status', nextStatus);
    setSearch(next);
  };
  const goToPage = (nextPage: number) => {
    const next = new URLSearchParams(search);
    next.set('page', String(nextPage)); setSearch(next);
  };

  return <main className="admin-page"><div className="admin-shell">
    <PageHeader eyebrow="Admin workspace" title="Service Providers" copy="View provider profiles currently visible through the platform API." />
    <div className="admin-toolbar"><label>Verification status<select value={status} onChange={(event) => update(event.target.value)}><option value="">All visible</option><option value="unverified">Unverified</option><option value="pending">Pending</option><option value="verified">Verified</option></select></label><span>{pagination.total} visible records</span></div>
    <PageState loading={loading} error={error} empty={!providers.length}>
      <div className="admin-record-list">
        {providers.map((provider) => <article className="admin-record-card" key={provider.id}>
          <div className="admin-record-main"><div><h2>{provider.businessName}</h2><p>{provider.profileDescription || 'No profile description provided.'}</p></div><StatusChip status={provider.verificationStatus} /></div>
          <dl className="admin-facts"><div><dt>Rating</dt><dd>{provider.ratingCount ? `${provider.ratingAverage?.toFixed(1) ?? '—'} (${provider.ratingCount})` : 'No ratings'}</dd></div><div><dt>Experience</dt><dd>{provider.experienceYears} years</dd></div><div><dt>Joined</dt><dd>{formatDate(provider.createdAt)}</dd></div></dl>
          {expanded === provider.id && <div className="admin-inline-details"><p><strong>Provider ID</strong> {provider.id}</p><p><strong>User ID</strong> {provider.userId}</p><Link to={`/providers/${provider.id}`}>Open public profile</Link></div>}
          <footer className="admin-row-actions"><button type="button" className="admin-secondary-action" aria-expanded={expanded === provider.id} onClick={() => setExpanded(expanded === provider.id ? null : provider.id)}>{expanded === provider.id ? 'Hide details' : 'Details'}</button><Link className="admin-primary-action" to={`/admin/credentials?providerId=${encodeURIComponent(provider.id)}`}>Credentials</Link></footer>
        </article>)}
      </div>
      <Pager pagination={pagination} onPage={goToPage} />
    </PageState>
  </div></main>;
}

const SERVICE_STATUSES: ServiceStatus[] = ['active', 'draft', 'inactive', 'archived'];

export function AdminServicesPage() {
  const [search, setSearch] = useSearchParams();
  const page = pageFrom(search.get('page'));
  const rawStatus = search.get('status');
  const status: ServiceStatus = SERVICE_STATUSES.includes(rawStatus as ServiceStatus) ? rawStatus as ServiceStatus : 'active';
  const [services, setServices] = useState<Service[]>([]);
  const [pagination, setPagination] = useState(EMPTY_PAGE);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError('');
    void providerApi.listAdminServices({ page, limit: 20, status, signal: controller.signal })
      .then((response) => { setServices(response.services); setPagination(response.pagination); })
      .catch((caught) => { if (!controller.signal.aborted) setError(messageForError(caught)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [page, status]);

  const setFilter = (nextStatus: ServiceStatus) => setSearch({ status: nextStatus });
  const goToPage = (nextPage: number) => setSearch({ status, page: String(nextPage) });

  return <main className="admin-page"><div className="admin-shell">
    <PageHeader eyebrow="Admin workspace" title="Service Listings" copy="Review service listings by their current platform status." />
    <div className="admin-filter-tabs" role="group" aria-label="Service status">{SERVICE_STATUSES.map((value) => <button type="button" key={value} className={status === value ? 'active' : ''} onClick={() => setFilter(value)}>{readable(value)}</button>)}</div>
    <div className="admin-toolbar admin-toolbar--summary"><span>{pagination.total} {status} services</span></div>
    <PageState loading={loading} error={error} empty={!services.length}>
      <div className="admin-record-list">{services.map((service) => <article className="admin-record-card" key={service.id}>
        <div className="admin-record-main"><div><h2>{service.title}</h2><p>{service.description}</p></div><StatusChip status={service.status} /></div>
        <dl className="admin-facts"><div><dt>Price</dt><dd>{formatMinorCurrency(service.priceMinor, service.currency)}</dd></div><div><dt>Provider</dt><dd><Link to={`/providers/${service.providerId}`}>{shortId(service.providerId)}</Link></dd></div><div><dt>Category</dt><dd>{shortId(service.categoryId)}</dd></div></dl>
        {!!service.skills.length && <ul className="admin-tags">{service.skills.map((skill) => <li key={skill}>{skill}</li>)}</ul>}
      </article>)}</div>
      <Pager pagination={pagination} onPage={goToPage} />
    </PageState>
  </div></main>;
}

export function AdminCredentialsPage() {
  const [search, setSearch] = useSearchParams();
  const providerId = search.get('providerId') || '';
  const page = pageFrom(search.get('page'));
  const [providers, setProviders] = useState<ProviderProfile[]>([]);
  const [credentials, setCredentials] = useState<Credential[]>([]);
  const [pagination, setPagination] = useState(EMPTY_PAGE);
  const [providerLoading, setProviderLoading] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    void providerApi.listProfiles({ page: 1, limit: 100, signal: controller.signal })
      .then((response) => setProviders(response.providers))
      .catch((caught) => { if (!controller.signal.aborted) setError(messageForError(caught)); })
      .finally(() => { if (!controller.signal.aborted) setProviderLoading(false); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!providerId) { setCredentials([]); setPagination(EMPTY_PAGE); setLoading(false); return; }
    const controller = new AbortController();
    setLoading(true); setError('');
    void providerApi.listCredentialsPage(providerId, { page, limit: 20, signal: controller.signal })
      .then((response) => { setCredentials(response.credentials); setPagination(response.pagination); })
      .catch((caught) => { if (!controller.signal.aborted) setError(messageForError(caught)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [providerId, page]);

  const selectedProvider = providers.find((provider) => provider.id === providerId);
  const selectProvider = (id: string) => setSearch(id ? { providerId: id } : {});
  const goToPage = (nextPage: number) => setSearch({ providerId, page: String(nextPage) });

  return <main className="admin-page"><div className="admin-shell">
    <PageHeader eyebrow="Admin workspace" title="Provider Credentials" copy="Select one provider to view the credential records available for that profile." />
    <div className="admin-toolbar"><label>Provider<select value={providerId} disabled={providerLoading} onChange={(event) => selectProvider(event.target.value)}><option value="">Select a provider</option>{providerId && !selectedProvider && <option value={providerId}>Selected provider ({shortId(providerId)})</option>}{providers.map((provider) => <option key={provider.id} value={provider.id}>{provider.businessName}</option>)}</select></label>{providerId && <span>{pagination.total} records for {selectedProvider?.businessName || shortId(providerId)}</span>}</div>
    {!providerId ? <div className={`admin-state ${error ? 'admin-state--error' : ''}`}>{error || 'Choose a provider to view credentials. The backend does not expose a platform-wide credential list.'}</div> : <PageState loading={loading} error={error} empty={!credentials.length}>
      <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Credential</th><th>Issuer</th><th>Status</th><th>Issued</th><th>Expires</th><th>Visibility</th></tr></thead><tbody>{credentials.map((credential) => <tr key={credential.id}><td><strong>{credential.credentialName || readable(credential.credentialTypeCode)}</strong><small>{readable(credential.credentialTypeCode)}</small></td><td>{credential.issuer || '—'}</td><td><StatusChip status={credential.verificationStatus} /></td><td>{formatDate(credential.issueDate)}</td><td>{formatDate(credential.expiryDate)}</td><td>{credential.isPublic ? 'Public' : 'Private'}</td></tr>)}</tbody></table></div>
      <Pager pagination={pagination} onPage={goToPage} />
    </PageState>}
    <p className="admin-limit-note">Provider selection uses the first 100 visible provider records; a direct provider link remains usable outside that set.</p>
  </div></main>;
}

const PAYMENT_STATUSES: PaymentStatus[] = ['pending', 'authorized', 'succeeded', 'failed', 'refunded', 'cancelled'];
const PAYMENT_CHIP: Record<PaymentStatus, string> = { pending: 'pending', authorized: 'confirmed', succeeded: 'completed', failed: 'rejected', refunded: 'inactive', cancelled: 'cancelled' };

function processorName(processor: string) {
  if (processor === 'stripe') return 'Stripe';
  if (processor === 'workshop_ai_mock') return 'Workshop AI Mock';
  return readable(processor);
}

export function AdminPaymentsPage() {
  const [search, setSearch] = useSearchParams();
  const page = pageFrom(search.get('page'));
  const rawStatus = search.get('status');
  const status = PAYMENT_STATUSES.includes(rawStatus as PaymentStatus) ? rawStatus as PaymentStatus : undefined;
  const [payments, setPayments] = useState<Payment[]>([]);
  const [pagination, setPagination] = useState(EMPTY_PAGE);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(''); setPayments([]);
    void paymentsApi.list({ page, limit: 20, status, signal: controller.signal })
      .then((response) => { setPayments(response.payments); setPagination(response.pagination); })
      .catch((caught) => { if (!controller.signal.aborted) setError(messageForError(caught)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [page, status]);

  const totals = useMemo(() => payments.reduce<Record<string, { listed: number; succeeded: number }>>((result, payment) => {
    const currency = payment.currency.toUpperCase();
    result[currency] ||= { listed: 0, succeeded: 0 };
    result[currency].listed += payment.amountMinor;
    if (payment.status === 'succeeded') result[currency].succeeded += payment.amountMinor;
    return result;
  }, {}), [payments]);
  const setFilter = (value: string) => setSearch(value ? { status: value } : {});
  const goToPage = (nextPage: number) => {
    const next = new URLSearchParams(); if (status) next.set('status', status); next.set('page', String(nextPage)); setSearch(next);
  };

  return <main className="admin-page"><div className="admin-shell">
    <PageHeader eyebrow="Finance" title="Payment Records" copy="View platform payment records and page-level amounts without treating gross payments as net income." />
    <div className="admin-toolbar"><label>Payment status<select value={status || ''} onChange={(event) => setFilter(event.target.value)}><option value="">All statuses</option>{PAYMENT_STATUSES.map((value) => <option key={value} value={value}>{readable(value)}</option>)}</select></label><span>{pagination.total} payment records</span></div>
    {!!Object.keys(totals).length && <section className="admin-amount-summary" aria-label="Current page amount summary"><div><p>Current page</p><strong>{payments.length} records shown</strong></div>{Object.entries(totals).map(([currency, amount]) => <div key={currency}><p>{currency} listed / succeeded</p><strong>{formatMinorCurrency(amount.listed, currency)} / {formatMinorCurrency(amount.succeeded, currency)}</strong></div>)}</section>}
    <PageState loading={loading} error={error} empty={!payments.length}>
      <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Payment</th><th>Booking / Payer</th><th>Source</th><th>Status</th><th>Amount</th><th>Created / Paid</th></tr></thead><tbody>{payments.map((payment) => <tr key={payment.id}><td><strong>{shortId(payment.id)}</strong><small>{payment.externalPaymentId ? shortId(payment.externalPaymentId) : 'No external reference'}</small></td><td><strong>{shortId(payment.bookingId)}</strong><small>{shortId(payment.payerId)}</small></td><td>{processorName(payment.processor)}</td><td><StatusChip status={payment.status} tone={PAYMENT_CHIP[payment.status]} /></td><td>{formatMinorCurrency(payment.amountMinor, payment.currency)}</td><td><strong>{formatDate(payment.createdAt)}</strong><small>Paid {formatDate(payment.paidAt)}</small></td></tr>)}</tbody></table></div>
      <Pager pagination={pagination} onPage={goToPage} />
    </PageState>
    <p className="admin-limit-note">Amount summaries cover only the records on this page and remain separated by currency. Refund amounts, fees and net revenue are not available from this API.</p>
  </div></main>;
}

export function AdminAccountPage() {
  const { user } = useAuth();
  if (!user) return null;
  return <main className="admin-page"><div className="admin-shell admin-shell--narrow">
    <PageHeader eyebrow="Admin workspace" title="My Account" copy="Your signed-in administrator account details." />
    <section className="admin-account-card"><div className="admin-account-identity"><span aria-hidden="true">{user.displayName.slice(0, 1).toUpperCase()}</span><div><h2>{user.displayName}</h2><p>{user.email}</p></div></div><dl className="admin-account-facts"><div><dt>Phone</dt><dd>{user.phone || 'Not provided'}</dd></div><div><dt>Account status</dt><dd><StatusChip status={user.accountStatus} /></dd></div><div><dt>Roles</dt><dd>{user.roles.map(readable).join(', ')}</dd></div><div><dt>Account created</dt><dd>{formatDate(user.createdAt)}</dd></div></dl></section>
  </div></main>;
}
