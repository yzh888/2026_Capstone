import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { adminCustomerApi } from '../api/adminCustomer';
import { adminCredentialsApi, type AdminCredential } from '../api/adminCredentials';
import { ApiError } from '../api/client';
import { providerApi } from '../api/provider';
import { AdminCredentialFile } from './AdminCredentialFile';
import './adminCredentials.css';
import { paymentsApi } from '../api/payments';
import { useAuth } from '../auth/AuthContext';
import type { AdminCustomerDetail, AdminCustomerListItem, AdminProviderDetail, AdminProviderListItem, AdminProviderOperationalStatus, AdminProviderVerificationStatus, Category, CustomerAccountStatus, MutableCustomerAccountStatus, Pagination, Payment, PaymentStatus, ProviderProfile, Service, ServiceStatus } from '../types/api';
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

function PageState({ loading, error, empty, children, retry, emptyCopy = 'No records match the current filter.' }: { loading: boolean; error: string; empty: boolean; children: React.ReactNode; retry?: () => void; emptyCopy?: string }) {
  if (loading) return <div className="admin-state" role="status">Loading current records…</div>;
  if (error) return <div className="admin-state admin-state--error" role="alert"><p>{error}</p>{retry && <button type="button" onClick={retry}>Retry</button>}</div>;
  if (empty) return <div className="admin-state">{emptyCopy}</div>;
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

const CUSTOMER_STATUSES: CustomerAccountStatus[] = ['pending', 'active', 'suspended', 'closed'];
const CUSTOMER_STATUS_CHIP: Record<CustomerAccountStatus, string> = {
  pending: 'pending',
  active: 'active',
  suspended: 'rejected',
  closed: 'inactive',
};

function nextCustomerAccountStatus(status: CustomerAccountStatus): MutableCustomerAccountStatus | null {
  if (status === 'active') return 'suspended';
  if (status === 'suspended') return 'active';
  return null;
}

function customerStatusConfirmation(
  customer: Pick<AdminCustomerListItem, 'displayName' | 'roles'>,
  targetStatus: MutableCustomerAccountStatus,
) {
  const hasProviderRole = customer.roles.includes('provider');
  return targetStatus === 'suspended'
    ? `Suspend the account for ${customer.displayName}?\n\nThe customer will be unable to sign in or use authenticated features.${hasProviderRole ? ' This user also has the Provider role, so their entire account, including Provider access and operations, will be affected.' : ''} Existing requests, bookings, and account history will not be deleted.`
    : `Reactivate the account for ${customer.displayName}?\n\nThe account will be able to sign in again, but previously invalidated credentials will not be restored and the user must log in again.${hasProviderRole ? " This will not automatically restore the Provider's operational or verification status." : ''}`;
}

export function AdminCustomersPage() {
  const [search, setSearch] = useSearchParams();
  const page = pageFrom(search.get('page'));
  const rawStatus = search.get('status');
  const status = CUSTOMER_STATUSES.includes(rawStatus as CustomerAccountStatus)
    ? rawStatus as CustomerAccountStatus
    : undefined;
  const q = search.get('q')?.trim() || '';
  const [query, setQuery] = useState(q);
  const [customers, setCustomers] = useState<AdminCustomerListItem[]>([]);
  const [pagination, setPagination] = useState(EMPTY_PAGE);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [success, setSuccess] = useState('');
  const [busyCustomerIds, setBusyCustomerIds] = useState<Set<string>>(() => new Set());
  const [reloadVersion, setReloadVersion] = useState(0);
  const customerStatusLocks = useRef(new Set<string>());

  useEffect(() => setQuery(q), [q]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError('');
    void adminCustomerApi.list({ page, limit: 10, status, q: q || undefined, signal: controller.signal })
      .then((response) => {
        const lastPage = Math.max(1, response.pagination.totalPages);
        if (page > lastPage) {
          const next = new URLSearchParams();
          if (q) next.set('q', q);
          if (status) next.set('status', status);
          if (lastPage > 1) next.set('page', String(lastPage));
          setSearch(next, { replace: true });
          return;
        }
        setCustomers(response.customers); setPagination(response.pagination);
      })
      .catch((caught) => { if (!controller.signal.aborted) setError(messageForError(caught)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [page, q, reloadVersion, setSearch, status]);

  const applyFilters = (nextQuery: string, nextStatus?: CustomerAccountStatus) => {
    setActionError(''); setSuccess('');
    const next = new URLSearchParams();
    const trimmed = nextQuery.trim();
    if (trimmed) next.set('q', trimmed);
    if (nextStatus) next.set('status', nextStatus);
    setSearch(next);
  };
  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    applyFilters(query, status);
  };
  const goToPage = (nextPage: number) => {
    setActionError(''); setSuccess('');
    const next = new URLSearchParams(search);
    next.set('page', String(nextPage));
    setSearch(next);
  };
  const listQuery = search.toString();

  const updateCustomerStatus = async (customer: AdminCustomerListItem) => {
    const targetStatus = nextCustomerAccountStatus(customer.accountStatus);
    if (!targetStatus || customerStatusLocks.current.has(customer.id)) return;
    if (!window.confirm(customerStatusConfirmation(customer, targetStatus))) return;

    customerStatusLocks.current.add(customer.id);
    setBusyCustomerIds((current) => new Set(current).add(customer.id));
    setActionError(''); setSuccess('');
    try {
      const response = await adminCustomerApi.updateStatus(customer.id, { accountStatus: targetStatus });
      setCustomers((current) => current.map((item) => item.id === customer.id ? response.customer : item));
      setSuccess(targetStatus === 'suspended'
        ? `${customer.displayName}'s account was suspended successfully.`
        : `${customer.displayName}'s account was reactivated successfully.`);
      setReloadVersion((current) => current + 1);
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === 'INVALID_STATUS_TRANSITION') {
        setActionError('The account status changed before this action completed. The latest customer list is being loaded.');
        setReloadVersion((current) => current + 1);
      } else {
        setActionError(messageForError(caught));
      }
    } finally {
      customerStatusLocks.current.delete(customer.id);
      setBusyCustomerIds((current) => {
        const next = new Set(current);
        next.delete(customer.id);
        return next;
      });
    }
  };

  return <main className="admin-page"><div className="admin-shell">
    <PageHeader eyebrow="Admin workspace" title="Customers" copy="Find customer accounts and review their current account details." />
    <form className="admin-toolbar admin-customer-toolbar" onSubmit={submitSearch}>
      <label>Search<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name or email" /></label>
      <label>Account status<select value={status || ''} onChange={(event) => applyFilters(query, event.target.value ? event.target.value as CustomerAccountStatus : undefined)}><option value="">All statuses</option>{CUSTOMER_STATUSES.map((value) => <option key={value} value={value}>{readable(value)}</option>)}</select></label>
      <button className="admin-primary-action" type="submit">Search</button>
    </form>
    {success && <p className="success" role="status">{success}</p>}
    {actionError && <p className="error" role="alert">{actionError}</p>}
    <PageState loading={loading} error={error} empty={!customers.length}>
      <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Customer</th><th>Account</th><th>Roles</th><th>Created</th><th>Account Actions</th><th>Action</th></tr></thead><tbody>{customers.map((customer) => {
        const targetStatus = nextCustomerAccountStatus(customer.accountStatus);
        const busy = busyCustomerIds.has(customer.id);
        return <tr key={customer.id}>
        <td><strong>{customer.displayName}</strong><small>{shortId(customer.id)}</small></td>
        <td><StatusChip status={customer.accountStatus} tone={CUSTOMER_STATUS_CHIP[customer.accountStatus]} /></td>
        <td>{customer.roles.length ? customer.roles.map(readable).join(', ') : 'None'}</td>
        <td>{formatDate(customer.createdAt)}</td>
        <td>{targetStatus ? <button className={customer.accountStatus === 'active' ? 'danger-action' : 'admin-primary-action'} type="button" disabled={busy} onClick={() => void updateCustomerStatus(customer)}>{busy ? customer.accountStatus === 'active' ? 'Suspending…' : 'Reactivating…' : customer.accountStatus === 'active' ? 'Suspend Account' : 'Reactivate Account'}</button> : '—'}</td>
        <td><div className="admin-table-actions"><Link to={`/admin/customers/${encodeURIComponent(customer.id)}${listQuery ? `?${listQuery}` : ''}`}>View details</Link></div></td>
      </tr>;})}</tbody></table></div>
      <Pager pagination={pagination} onPage={goToPage} />
    </PageState>
  </div></main>;
}

export function AdminCustomerDetailPage() {
  const { customerId = '' } = useParams();
  const [search] = useSearchParams();
  const [customer, setCustomer] = useState<AdminCustomerDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [success, setSuccess] = useState('');
  const [statusBusy, setStatusBusy] = useState(false);
  const statusUpdateLock = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(''); setActionError(''); setSuccess(''); setCustomer(null);
    void adminCustomerApi.get(customerId, controller.signal)
      .then((response) => setCustomer(response.customer))
      .catch((caught) => { if (!controller.signal.aborted) setError(messageForError(caught)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [customerId]);

  const updateAccountStatus = async () => {
    if (!customer || statusUpdateLock.current) return;
    const targetStatus = nextCustomerAccountStatus(customer.accountStatus);
    if (!targetStatus) return;
    if (!window.confirm(customerStatusConfirmation(customer, targetStatus))) return;

    statusUpdateLock.current = true;
    setStatusBusy(true);
    setActionError('');
    setSuccess('');
    try {
      const response = await adminCustomerApi.updateStatus(customer.id, { accountStatus: targetStatus });
      setCustomer(response.customer);
      setSuccess(targetStatus === 'suspended'
        ? 'Customer account suspended successfully.'
        : 'Customer account reactivated successfully. The customer must log in again.');
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === 'INVALID_STATUS_TRANSITION') {
        let conflictMessage = 'The account status changed before this action completed.';
        try {
          const response = await adminCustomerApi.get(customer.id);
          setCustomer(response.customer);
          conflictMessage += ' The latest customer details have been loaded.';
        } catch (refreshError) {
          conflictMessage += ` The latest details could not be loaded: ${messageForError(refreshError)}`;
        }
        setActionError(conflictMessage);
      } else {
        setActionError(messageForError(caught));
      }
    } finally {
      statusUpdateLock.current = false;
      setStatusBusy(false);
    }
  };

  const listQuery = search.toString();
  const canUpdateStatus = customer?.accountStatus === 'active' || customer?.accountStatus === 'suspended';
  return <main className="admin-page"><div className="admin-shell">
    <Link className="back-link" to={`/admin/customers${listQuery ? `?${listQuery}` : ''}`}>← Back to customers</Link>
    <PageHeader eyebrow="Admin workspace" title="Customer Details" copy="View the account information currently available to administrators." />
    {success && <p className="success" role="status">{success}</p>}
    {actionError && <p className="error" role="alert">{actionError}</p>}
    <PageState loading={loading} error={error} empty={!customer}>
      {customer && <div className="admin-provider-detail">
        <section className="admin-panel admin-provider-identity">
          <header><div><p className="admin-kicker">Customer identity</p><h2>{customer.displayName}</h2><p>{customer.email}</p></div></header>
          <p>Customer since {formatDate(customer.createdAt)} · {customer.roles.length ? customer.roles.map(readable).join(', ') : 'No assigned roles'}</p>
        </section>
        <section className="admin-panel">
          <header><div><p className="admin-kicker">Account overview</p><h2>Current standing</h2></div></header>
          <dl className="admin-provider-detail-list"><div><dt>Account status</dt><dd><StatusChip status={customer.accountStatus} tone={CUSTOMER_STATUS_CHIP[customer.accountStatus]} /></dd></div><div><dt>Roles</dt><dd>{customer.roles.length ? customer.roles.map(readable).join(', ') : 'None'}</dd></div></dl>
          {canUpdateStatus && <footer className="admin-row-actions"><button className={customer.accountStatus === 'active' ? 'danger-action' : 'admin-primary-action'} type="button" disabled={statusBusy} onClick={() => void updateAccountStatus()}>{statusBusy ? customer.accountStatus === 'active' ? 'Suspending…' : 'Reactivating…' : customer.accountStatus === 'active' ? 'Suspend Account' : 'Reactivate Account'}</button></footer>}
        </section>
        <section className="admin-panel admin-provider-detail-wide">
          <header><div><p className="admin-kicker">Account record</p><h2>Record details</h2></div></header>
          <dl className="admin-provider-detail-grid"><div><dt>Customer ID</dt><dd>{customer.id}</dd></div><div><dt>Created</dt><dd>{formatDate(customer.createdAt)}</dd></div><div><dt>Last updated</dt><dd>{formatDate(customer.updatedAt)}</dd></div></dl>
        </section>
      </div>}
    </PageState>
  </div></main>;
}

const PROVIDER_OPERATIONAL_STATUSES: AdminProviderOperationalStatus[] = ['active', 'suspended'];
const PROVIDER_VERIFICATION_STATUSES: AdminProviderVerificationStatus[] = ['unverified', 'pending', 'verified', 'rejected', 'suspended'];
const PROVIDER_STATUS_CHIP: Record<string, string> = {
  active: 'active',
  verified: 'verified',
  pending: 'pending',
  unverified: 'unverified',
  suspended: 'rejected',
  rejected: 'rejected',
  closed: 'inactive',
};

const PROVIDER_LIST_PARAMETERS = ['page', 'q', 'operationalStatus', 'accountStatus', 'verificationStatus'] as const;

function providerCredentialsPath(providerId: string, listSearch: URLSearchParams) {
  const credentialSearch = new URLSearchParams({ providerId });
  for (const parameter of PROVIDER_LIST_PARAMETERS) {
    const value = listSearch.get(parameter);
    if (value) credentialSearch.set(`list${parameter[0].toUpperCase()}${parameter.slice(1)}`, value);
  }
  return `/admin/credentials?${credentialSearch}`;
}

export function AdminProvidersPage() {
  const [search, setSearch] = useSearchParams();
  const page = pageFrom(search.get('page'));
  const rawOperationalStatus = search.get('operationalStatus');
  const operationalStatus = PROVIDER_OPERATIONAL_STATUSES.includes(rawOperationalStatus as AdminProviderOperationalStatus)
    ? rawOperationalStatus as AdminProviderOperationalStatus
    : undefined;
  const rawAccountStatus = search.get('accountStatus');
  const accountStatus = CUSTOMER_STATUSES.includes(rawAccountStatus as CustomerAccountStatus)
    ? rawAccountStatus as CustomerAccountStatus
    : undefined;
  const rawVerificationStatus = search.get('verificationStatus');
  const verificationStatus = PROVIDER_VERIFICATION_STATUSES.includes(rawVerificationStatus as AdminProviderVerificationStatus)
    ? rawVerificationStatus as AdminProviderVerificationStatus
    : undefined;
  const q = search.get('q')?.trim() || '';
  const [query, setQuery] = useState(q);
  const [providers, setProviders] = useState<AdminProviderListItem[]>([]);
  const [pagination, setPagination] = useState(EMPTY_PAGE);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => setQuery(q), [q]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(''); setProviders([]);
    void providerApi.listAdminProfiles({ page, limit: 10, operationalStatus, accountStatus, verificationStatus, q: q || undefined, signal: controller.signal })
      .then((response) => { if (!controller.signal.aborted) { setProviders(response.providers); setPagination(response.pagination); } })
      .catch((caught) => { if (!controller.signal.aborted) setError(messageForError(caught)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [accountStatus, attempt, operationalStatus, page, q, verificationStatus]);

  const applyFilters = ({
    nextQuery = query,
    nextOperationalStatus = operationalStatus,
    nextAccountStatus = accountStatus,
    nextVerificationStatus = verificationStatus,
  }: {
    nextQuery?: string;
    nextOperationalStatus?: AdminProviderOperationalStatus | null;
    nextAccountStatus?: CustomerAccountStatus | null;
    nextVerificationStatus?: AdminProviderVerificationStatus | null;
  } = {}) => {
    const next = new URLSearchParams();
    const trimmed = nextQuery.trim();
    if (trimmed) next.set('q', trimmed);
    if (nextOperationalStatus) next.set('operationalStatus', nextOperationalStatus);
    if (nextAccountStatus) next.set('accountStatus', nextAccountStatus);
    if (nextVerificationStatus) next.set('verificationStatus', nextVerificationStatus);
    setSearch(next);
  };
  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    applyFilters();
  };
  const goToPage = (nextPage: number) => {
    const next = new URLSearchParams(search);
    next.set('page', String(nextPage)); setSearch(next);
  };
  const listQuery = search.toString();

  return <main className="admin-page"><div className="admin-shell">
    <PageHeader eyebrow="Admin workspace" title="Service Providers" copy="Search and review every provider record available to administrators." />
    <form className="admin-toolbar admin-provider-toolbar" onSubmit={submitSearch}>
      <label>Search<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Business, owner or email" /></label>
      <label>Operational status<select value={operationalStatus || ''} onChange={(event) => applyFilters({ nextOperationalStatus: event.target.value ? event.target.value as AdminProviderOperationalStatus : null })}><option value="">All statuses</option>{PROVIDER_OPERATIONAL_STATUSES.map((value) => <option key={value} value={value}>{readable(value)}</option>)}</select></label>
      <label>Account status<select value={accountStatus || ''} onChange={(event) => applyFilters({ nextAccountStatus: event.target.value ? event.target.value as CustomerAccountStatus : null })}><option value="">All statuses</option>{CUSTOMER_STATUSES.map((value) => <option key={value} value={value}>{readable(value)}</option>)}</select></label>
      <label>Verification status<select value={verificationStatus || ''} onChange={(event) => applyFilters({ nextVerificationStatus: event.target.value ? event.target.value as AdminProviderVerificationStatus : null })}><option value="">All statuses</option>{PROVIDER_VERIFICATION_STATUSES.map((value) => <option key={value} value={value}>{readable(value)}</option>)}</select></label>
      <button className="admin-primary-action" type="submit">Search</button>
    </form>
    <PageState loading={loading} error={error} empty={!providers.length} retry={() => setAttempt((value) => value + 1)}>
      <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Provider</th><th>Operations</th><th>Account</th><th>Verification</th><th>Created</th><th>Actions</th></tr></thead><tbody>{providers.map((provider) => <tr key={provider.id}>
        <td><strong>{provider.businessName}</strong><small>{provider.ownerDisplayName}</small></td>
        <td><StatusChip status={provider.operationalStatus} tone={PROVIDER_STATUS_CHIP[provider.operationalStatus]} /></td>
        <td><StatusChip status={provider.accountStatus} tone={PROVIDER_STATUS_CHIP[provider.accountStatus]} /></td>
        <td><StatusChip status={provider.verificationStatus} tone={PROVIDER_STATUS_CHIP[provider.verificationStatus]} /></td>
        <td>{formatDate(provider.createdAt)}</td>
        <td><div className="admin-table-actions"><Link to={`/admin/providers/${encodeURIComponent(provider.id)}${listQuery ? `?${listQuery}` : ''}`}>View details</Link><Link to={providerCredentialsPath(provider.id, search)}>Credentials</Link></div></td>
      </tr>)}</tbody></table></div>
      <Pager pagination={pagination} onPage={goToPage} />
    </PageState>
    {!loading && !error && <p className="admin-limit-note">{pagination.total} provider records match the current filters.</p>}
  </div></main>;
}

export function AdminProviderDetailPage() {
  const { providerId = '' } = useParams();
  const [search] = useSearchParams();
  const [provider, setProvider] = useState<AdminProviderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [success, setSuccess] = useState('');
  const [statusBusy, setStatusBusy] = useState(false);
  const [publicProvider, setPublicProvider] = useState<ProviderProfile | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const statusUpdateLock = useRef(false);
  const avatarDeleteLock = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(''); setActionError(''); setSuccess(''); setProvider(null);
    void providerApi.getAdminProfile(providerId, controller.signal)
      .then((response) => setProvider(response.provider))
      .catch((caught) => { if (!controller.signal.aborted) setError(messageForError(caught)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [providerId]);

  const publicAvatarEligible = !!provider
    && provider.hasProviderRole
    && provider.accountStatus === 'active'
    && provider.operationalStatus === 'active'
    && provider.verificationStatus !== 'rejected'
    && provider.verificationStatus !== 'suspended';

  useEffect(() => {
    setPublicProvider(null);
    if (!provider || !publicAvatarEligible) return;
    const controller = new AbortController();
    void providerApi.getPublic(provider.id, controller.signal)
      .then((response) => setPublicProvider(response.provider))
      .catch(() => { /* Public visibility failure must not affect the Admin detail. */ });
    return () => controller.abort();
  }, [provider, publicAvatarEligible]);

  const updateOperationalStatus = async () => {
    if (!provider || statusUpdateLock.current) return;
    const targetStatus: AdminProviderOperationalStatus = provider.operationalStatus === 'active' ? 'suspended' : 'active';
    const confirmation = targetStatus === 'suspended'
      ? 'Suspend this provider\'s operations?\n\nThe provider will be unable to accept new business normally and may no longer appear in public search or service listings. This will not disable account login or delete historical requests, quotes, or bookings.'
      : 'Resume this provider\'s operations?\n\nResuming operations does not approve verification or change the owner account status. Public visibility and eligibility for new business still depend on the provider\'s other qualification requirements.';
    if (!window.confirm(confirmation)) return;

    statusUpdateLock.current = true;
    setStatusBusy(true);
    setActionError('');
    setSuccess('');
    try {
      const response = await providerApi.updateAdminOperationalStatus(provider.id, { operationalStatus: targetStatus });
      setProvider(response.provider);
      setSuccess(targetStatus === 'suspended'
        ? 'Provider operations suspended successfully.'
        : 'Provider operations resumed successfully.');
    } catch (caught) {
      if (caught instanceof ApiError && (caught.code === 'PROVIDER_STATE_CHANGED' || caught.status === 409)) {
        let conflictMessage = 'The provider operational status changed before this action completed.';
        try {
          const response = await providerApi.getAdminProfile(provider.id);
          setProvider(response.provider);
          conflictMessage += ' The latest provider details have been loaded.';
        } catch (refreshError) {
          conflictMessage += ` The latest details could not be loaded: ${messageForError(refreshError)}`;
        }
        setActionError(conflictMessage);
      } else {
        setActionError(messageForError(caught));
      }
    } finally {
      statusUpdateLock.current = false;
      setStatusBusy(false);
    }
  };

  const removeAvatar = async () => {
    if (!provider || !publicProvider?.profileImageUrl || avatarDeleteLock.current) return;
    const confirmation = `Remove the current avatar for ${provider.businessName}?\n\nThe image will be removed from the provider profile. Other provider details and statuses will not be changed.`;
    if (!window.confirm(confirmation)) return;

    avatarDeleteLock.current = true;
    setAvatarBusy(true);
    setActionError(''); setSuccess('');
    try {
      const response = await providerApi.removeAvatar(provider.id);
      setPublicProvider(response.provider);
      setSuccess('Provider avatar removed successfully.');
    } catch (caught) {
      setActionError(messageForError(caught));
    } finally {
      avatarDeleteLock.current = false;
      setAvatarBusy(false);
    }
  };

  const listQuery = search.toString();
  const publicProfileAvailable = provider?.hasProviderRole
    && provider.accountStatus === 'active'
    && provider.operationalStatus === 'active'
    && provider.verificationStatus === 'verified';

  return <main className="admin-page"><div className="admin-shell">
    <Link className="back-link" to={`/admin/providers${listQuery ? `?${listQuery}` : ''}`}>← Back to providers</Link>
    <PageHeader eyebrow="Provider management" title="Provider Details" copy="Review provider identity, account state and business information." />
    {success && <p className="success" role="status">{success}</p>}
    {actionError && <p className="error" role="alert">{actionError}</p>}
    <PageState loading={loading} error={error} empty={!provider}>
      {provider && <div className="admin-provider-detail">
        <section className="admin-panel admin-provider-identity">
          <header><div><p className="admin-kicker">Provider identity</p><h2>{provider.businessName}</h2><p>{provider.ownerDisplayName} · {provider.ownerEmail}</p></div></header>
          {publicProvider?.profileImageUrl && <div className="admin-provider-avatar"><img src={publicProvider.profileImageUrl} alt={`${provider.businessName} avatar`} /><div><strong>Current avatar</strong><p>Public provider profile image</p></div><button className="danger-action" type="button" disabled={avatarBusy} onClick={() => void removeAvatar()}>{avatarBusy ? 'Removing…' : 'Remove Avatar'}</button></div>}
          <p>{provider.profileDescription || 'No profile description provided.'}</p>
          <div className="admin-row-actions">{publicProfileAvailable && <Link className="admin-secondary-action" to={`/providers/${encodeURIComponent(provider.id)}`}>Open public profile</Link>}<Link className="admin-primary-action" to={providerCredentialsPath(provider.id, search)}>View credentials</Link></div>
        </section>
        <section className="admin-panel">
          <header><div><p className="admin-kicker">Status overview</p><h2>Current standing</h2></div></header>
          <dl className="admin-provider-detail-list">
            <div><dt>Operational status</dt><dd><StatusChip status={provider.operationalStatus} tone={PROVIDER_STATUS_CHIP[provider.operationalStatus]} /></dd></div>
            <div><dt>Account status</dt><dd><StatusChip status={provider.accountStatus} tone={PROVIDER_STATUS_CHIP[provider.accountStatus]} /></dd></div>
            <div><dt>Verification status</dt><dd><StatusChip status={provider.verificationStatus} tone={PROVIDER_STATUS_CHIP[provider.verificationStatus]} /></dd></div>
            <div><dt>Provider role</dt><dd>{provider.hasProviderRole ? 'Assigned' : 'Missing'}</dd></div>
          </dl>
          <footer className="admin-row-actions"><button className={provider.operationalStatus === 'active' ? 'danger-action' : 'admin-primary-action'} type="button" disabled={statusBusy} onClick={() => void updateOperationalStatus()}>{statusBusy ? provider.operationalStatus === 'active' ? 'Suspending…' : 'Resuming…' : provider.operationalStatus === 'active' ? 'Suspend Operations' : 'Resume Operations'}</button></footer>
        </section>
        <section className="admin-panel admin-provider-detail-wide">
          <header><div><p className="admin-kicker">Business record</p><h2>Profile and record details</h2></div></header>
          <dl className="admin-provider-detail-grid">
            <div><dt>Experience</dt><dd>{provider.experienceYears} years</dd></div>
            <div><dt>Rating</dt><dd>{provider.ratingCount ? `${provider.ratingAverage.toFixed(1)} from ${provider.ratingCount} reviews` : 'No ratings'}</dd></div>
            <div><dt>Provider ID</dt><dd>{provider.id}</dd></div>
            <div><dt>User ID</dt><dd>{provider.userId}</dd></div>
            <div><dt>Created</dt><dd>{formatDate(provider.createdAt)}</dd></div>
            <div><dt>Last updated</dt><dd>{formatDate(provider.updatedAt)}</dd></div>
          </dl>
        </section>
      </div>}
    </PageState>
  </div></main>;
}

const SERVICE_STATUSES: ServiceStatus[] = ['active', 'draft', 'inactive', 'archived'];
const SERVICE_STATUS_CHIP: Record<ServiceStatus, string> = {
  active: 'active',
  draft: 'draft',
  inactive: 'inactive',
  archived: 'inactive',
};

function currencyFractionDigits(currency: string) {
  try {
    return new Intl.NumberFormat('en-AU', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

function servicePriceInput(service: Pick<Service, 'priceMinor' | 'currency'>) {
  const digits = currencyFractionDigits(service.currency);
  return (service.priceMinor / (10 ** digits)).toFixed(digits);
}

export function AdminServicesPage() {
  const [search, setSearch] = useSearchParams();
  const page = pageFrom(search.get('page'));
  const rawStatus = search.get('status');
  const status: ServiceStatus = SERVICE_STATUSES.includes(rawStatus as ServiceStatus) ? rawStatus as ServiceStatus : 'active';
  const categoryId = search.get('categoryId') || '';
  const providerId = search.get('providerId') || '';
  const [services, setServices] = useState<Service[]>([]);
  const [pagination, setPagination] = useState(EMPTY_PAGE);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [success, setSuccess] = useState('');
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryError, setCategoryError] = useState('');
  const [providerQuery, setProviderQuery] = useState('');
  const [providerResults, setProviderResults] = useState<AdminProviderListItem[]>([]);
  const [selectedProvider, setSelectedProvider] = useState<AdminProviderListItem | null>(null);
  const [providerNames, setProviderNames] = useState<Record<string, string>>({});
  const [providerSearchLoading, setProviderSearchLoading] = useState(false);
  const [providerSearchError, setProviderSearchError] = useState('');
  const [showProviderResults, setShowProviderResults] = useState(false);
  const [busyServiceIds, setBusyServiceIds] = useState<Set<string>>(() => new Set());
  const [reloadVersion, setReloadVersion] = useState(0);
  const deactivateLocks = useRef(new Set<string>());
  const providerSearchController = useRef<AbortController | null>(null);
  const providerSearchSequence = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    void providerApi.listCategories(controller.signal)
      .then((response) => setCategories(response.categories))
      .catch((caught) => { if (!controller.signal.aborted) setCategoryError(messageForError(caught)); });
    return () => controller.abort();
  }, []);

  useEffect(() => () => providerSearchController.current?.abort(), []);

  useEffect(() => {
    if (!providerId) {
      setSelectedProvider(null);
      return;
    }
    const known = providerResults.find((provider) => provider.id === providerId);
    if (known) {
      setSelectedProvider(known);
      setProviderNames((current) => ({ ...current, [known.id]: known.businessName }));
      return;
    }
    const controller = new AbortController();
    void providerApi.getAdminProfile(providerId, controller.signal)
      .then(({ provider }) => {
        setSelectedProvider(provider);
        setProviderNames((current) => ({ ...current, [provider.id]: provider.businessName }));
      })
      .catch((caught) => {
        if (!controller.signal.aborted) {
          setSelectedProvider(null);
          setProviderSearchError(`The selected provider name could not be restored: ${messageForError(caught)}`);
        }
      });
    return () => controller.abort();
  }, [providerId, providerResults]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(''); setServices([]);
    void providerApi.listAdminServices({ page, limit: 10, status, categoryId: categoryId || undefined, providerId: providerId || undefined, signal: controller.signal })
      .then((response) => {
        const lastPage = Math.max(1, response.pagination.totalPages);
        if (page > lastPage) {
          const next = new URLSearchParams(search);
          next.set('status', status);
          if (lastPage > 1) next.set('page', String(lastPage));
          else next.delete('page');
          setSearch(next, { replace: true });
          return;
        }
        setServices(response.services); setPagination(response.pagination);
      })
      .catch((caught) => { if (!controller.signal.aborted) setError(messageForError(caught)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [categoryId, page, providerId, reloadVersion, search, setSearch, status]);

  const applyFilters = ({
    nextStatus = status,
    nextCategoryId = categoryId,
    nextProviderId = providerId,
  }: {
    nextStatus?: ServiceStatus;
    nextCategoryId?: string;
    nextProviderId?: string;
  } = {}) => {
    setActionError(''); setSuccess('');
    const next = new URLSearchParams();
    next.set('status', nextStatus);
    if (nextCategoryId) next.set('categoryId', nextCategoryId);
    if (nextProviderId) next.set('providerId', nextProviderId);
    setSearch(next);
  };

  const searchProviders = async (event: FormEvent) => {
    event.preventDefault();
    const q = providerQuery.trim();
    if (!q) {
      setProviderResults([]); setShowProviderResults(true);
      setProviderSearchError('Enter a provider business or owner name.');
      return;
    }
    providerSearchController.current?.abort();
    const controller = new AbortController();
    providerSearchController.current = controller;
    const sequence = ++providerSearchSequence.current;
    setProviderSearchLoading(true); setProviderSearchError(''); setShowProviderResults(true);
    try {
      const response = await providerApi.listAdminProfiles({ page: 1, limit: 10, q, signal: controller.signal });
      if (sequence !== providerSearchSequence.current) return;
      setProviderResults(response.providers);
      setProviderNames((current) => Object.fromEntries([
        ...Object.entries(current),
        ...response.providers.map((provider) => [provider.id, provider.businessName]),
      ]));
    } catch (caught) {
      if (!controller.signal.aborted && sequence === providerSearchSequence.current) {
        setProviderResults([]);
        setProviderSearchError(messageForError(caught));
      }
    } finally {
      if (!controller.signal.aborted && sequence === providerSearchSequence.current) setProviderSearchLoading(false);
    }
  };

  const chooseProvider = (provider: AdminProviderListItem) => {
    setSelectedProvider(provider); setProviderQuery(provider.businessName);
    setShowProviderResults(false); setProviderSearchError('');
    setProviderNames((current) => ({ ...current, [provider.id]: provider.businessName }));
    applyFilters({ nextProviderId: provider.id });
  };

  const clearProvider = () => {
    providerSearchController.current?.abort();
    setSelectedProvider(null); setProviderQuery(''); setProviderResults([]);
    setShowProviderResults(false); setProviderSearchError('');
    applyFilters({ nextProviderId: '' });
  };

  const goToPage = (nextPage: number) => {
    const next = new URLSearchParams(search);
    next.set('status', status); next.set('page', String(nextPage));
    setSearch(next);
  };

  const deactivateService = async (service: Service) => {
    if (service.status !== 'active' || deactivateLocks.current.has(service.id)) return;
    if (!window.confirm(`Deactivate “${service.title}”?\n\nThis stops the listing from being active. It does not permanently delete the service.`)) return;
    deactivateLocks.current.add(service.id);
    setBusyServiceIds((current) => new Set(current).add(service.id));
    setActionError(''); setSuccess('');
    try {
      await providerApi.deactivateService(service.id);
      setSuccess(`“${service.title}” was deactivated successfully.`);
      setReloadVersion((current) => current + 1);
    } catch (caught) {
      setActionError(messageForError(caught));
    } finally {
      deactivateLocks.current.delete(service.id);
      setBusyServiceIds((current) => {
        const next = new Set(current); next.delete(service.id); return next;
      });
    }
  };

  const listParams = new URLSearchParams(search);
  listParams.set('status', status);
  const listQuery = listParams.toString();
  const categoryName = (id: string) => categories.find((category) => category.id === id)?.name || `Category ${shortId(id)}`;
  const providerName = (id: string) => providerNames[id] || `Provider ${shortId(id)}`;

  return <main className="admin-page"><div className="admin-shell">
    <PageHeader eyebrow="Admin workspace" title="Services" copy="Manage service listings across the platform within the available service API." />
    {success && <p className="success" role="status">{success}</p>}
    {actionError && <p className="error" role="alert">{actionError}</p>}
    <form className="admin-toolbar admin-service-toolbar" onSubmit={searchProviders}>
      <label>Service status<select value={status} onChange={(event) => applyFilters({ nextStatus: event.target.value as ServiceStatus })}>{SERVICE_STATUSES.map((value) => <option key={value} value={value}>{readable(value)}</option>)}</select></label>
      <label>Category<select value={categoryId} onChange={(event) => applyFilters({ nextCategoryId: event.target.value })}><option value="">All categories</option>{categoryId && !categories.some((category) => category.id === categoryId) && <option value={categoryId}>Selected category ({shortId(categoryId)})</option>}{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
      <div className="admin-provider-filter">
        <label>Provider search<input type="search" value={providerQuery} onChange={(event) => setProviderQuery(event.target.value)} placeholder="Business or owner name" /></label>
        <button className="admin-secondary-action" type="submit" disabled={providerSearchLoading}>{providerSearchLoading ? 'Searching…' : 'Find provider'}</button>
        {selectedProvider && <div className="admin-selected-provider"><span><strong>{selectedProvider.businessName}</strong><small>{selectedProvider.ownerDisplayName}</small></span><button type="button" onClick={clearProvider}>Clear</button></div>}
        {showProviderResults && <div className="admin-provider-results" role="listbox" aria-label="Provider search results">
          {providerSearchLoading ? <p>Searching providers…</p> : providerSearchError ? <p className="error">{providerSearchError}</p> : providerResults.length ? providerResults.map((provider) => <button type="button" role="option" aria-selected={provider.id === providerId} key={provider.id} onClick={() => chooseProvider(provider)}><strong>{provider.businessName}</strong><small>{provider.ownerDisplayName} · {shortId(provider.id)}</small></button>) : <p>No matching providers found.</p>}
        </div>}
      </div>
    </form>
    {categoryError && <p className="error" role="alert">Categories could not be loaded: {categoryError}</p>}
    <PageState loading={loading} error={error} empty={!services.length}>
      <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Service / Provider</th><th>Category</th><th>Status</th><th>Price</th><th>Actions</th><th>Deactivate</th></tr></thead><tbody>{services.map((service) => <tr key={service.id}>
        <td><strong>{service.title}</strong><small>{providerName(service.providerId)}</small></td>
        <td>{categoryName(service.categoryId)}</td>
        <td><StatusChip status={service.status} tone={SERVICE_STATUS_CHIP[service.status]} /></td>
        <td>{formatMinorCurrency(service.priceMinor, service.currency)}</td>
        <td><div className="admin-table-actions"><Link to={`/admin/services/${encodeURIComponent(service.id)}?${listQuery}`}>View details</Link></div></td>
        <td>{service.status === 'active' ? <button className="danger-action" type="button" disabled={busyServiceIds.has(service.id)} onClick={() => void deactivateService(service)}>{busyServiceIds.has(service.id) ? 'Deactivating…' : 'Deactivate'}</button> : '—'}</td>
      </tr>)}</tbody></table></div>
      <Pager pagination={pagination} onPage={goToPage} />
    </PageState>
    {!loading && !error && <p className="admin-limit-note">{pagination.total} {status} service records match the current filters.</p>}
  </div></main>;
}

export function AdminServiceDetailPage() {
  const { serviceId = '' } = useParams();
  const [search] = useSearchParams();
  const [service, setService] = useState<Service | null>(null);
  const [provider, setProvider] = useState<AdminProviderDetail | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [success, setSuccess] = useState('');
  const [saveBusy, setSaveBusy] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const [statusTarget, setStatusTarget] = useState<ServiceStatus | null>(null);
  const [reloadVersion, setReloadVersion] = useState(0);
  const statusLock = useRef(false);
  const saveLock = useRef(false);
  const [form, setForm] = useState({ categoryId: '', title: '', description: '', price: '', currency: '', skills: '' });

  const loadForm = (nextService: Service) => setForm({
    categoryId: nextService.categoryId,
    title: nextService.title,
    description: nextService.description,
    price: servicePriceInput(nextService),
    currency: nextService.currency,
    skills: nextService.skills.join(', '),
  });

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError('');
    void Promise.all([
      providerApi.getService(serviceId, controller.signal),
      providerApi.listCategories(controller.signal).catch(() => ({ categories: [] as Category[], pagination: EMPTY_PAGE })),
    ]).then(async ([serviceResponse, categoryResponse]) => {
      if (controller.signal.aborted) return;
      setService(serviceResponse.service); loadForm(serviceResponse.service);
      setCategories(categoryResponse.categories);
      try {
        const providerResponse = await providerApi.getAdminProfile(serviceResponse.service.providerId, controller.signal);
        if (!controller.signal.aborted) setProvider(providerResponse.provider);
      } catch {
        if (!controller.signal.aborted) setProvider(null);
      }
    }).catch((caught) => { if (!controller.signal.aborted) setError(messageForError(caught)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [reloadVersion, serviceId]);

  const saveService = async (event: FormEvent) => {
    event.preventDefault();
    if (!service || saveLock.current) return;
    const title = form.title.trim();
    const description = form.description.trim();
    const currency = form.currency.trim().toUpperCase();
    const skills = form.skills.split(',').map((value) => value.trim()).filter(Boolean);
    const price = Number(form.price);
    if (title.length < 2 || title.length > 160) { setActionError('Service name must contain between 2 and 160 characters.'); return; }
    if (!description || description.length > 5000) { setActionError('Description is required and must not exceed 5,000 characters.'); return; }
    if (!form.categoryId) { setActionError('Select a category.'); return; }
    if (!/^[A-Z]{3}$/.test(currency)) { setActionError('Currency must be a three-letter code.'); return; }
    if (!Number.isFinite(price) || price < 0) { setActionError('Enter a valid non-negative price.'); return; }
    if (skills.length > 30 || skills.some((skill) => skill.length > 80)) { setActionError('Use at most 30 skills, with no more than 80 characters per skill.'); return; }

    const priceMinor = Math.round(price * (10 ** currencyFractionDigits(currency)));
    if (!Number.isSafeInteger(priceMinor)) { setActionError('The price is outside the supported range.'); return; }

    saveLock.current = true; setSaveBusy(true); setActionError(''); setSuccess('');
    try {
      const response = await providerApi.updateService(service.id, {
        categoryId: form.categoryId,
        title,
        description,
        priceMinor,
        currency,
        skills,
      });
      setService(response.service); loadForm(response.service);
      setSuccess('Service details saved successfully.');
    } catch (caught) {
      setActionError(messageForError(caught));
    } finally {
      saveLock.current = false; setSaveBusy(false);
    }
  };

  const changeStatus = async (targetStatus: ServiceStatus) => {
    if (!service || targetStatus === service.status || statusLock.current) return;
    const label = targetStatus === 'active' ? 'activate' : targetStatus === 'inactive' ? 'deactivate' : targetStatus === 'draft' ? 'move to draft' : 'archive';
    const consequence = targetStatus === 'inactive'
      ? 'This stops the listing from being active. It does not permanently delete the service.'
      : targetStatus === 'archived'
        ? 'The listing will remain in the historical service record and can be changed again later.'
        : targetStatus === 'active'
          ? 'The backend will re-check whether the provider is currently eligible to offer this service.'
          : 'The listing will no longer be active and will return to draft status.';
    if (!window.confirm(`${label[0].toUpperCase()}${label.slice(1)} “${service.title}”?\n\n${consequence}`)) return;

    statusLock.current = true; setStatusBusy(true); setStatusTarget(targetStatus); setActionError(''); setSuccess('');
    try {
      const response = targetStatus === 'inactive'
        ? await providerApi.deactivateService(service.id)
        : await providerApi.updateService(service.id, { status: targetStatus });
      setService(response.service); loadForm(response.service);
      setSuccess(`Service status changed to ${readable(response.service.status)}.`);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 409) {
        setActionError(`${messageForError(caught)} The latest service details are being loaded.`);
        setReloadVersion((current) => current + 1);
      } else {
        setActionError(messageForError(caught));
      }
    } finally {
      statusLock.current = false; setStatusBusy(false); setStatusTarget(null);
    }
  };

  const listQuery = search.toString();
  const category = service ? categories.find((item) => item.id === service.categoryId) : undefined;
  return <main className="admin-page"><div className="admin-shell">
    <Link className="back-link" to={`/admin/services${listQuery ? `?${listQuery}` : ''}`}>← Back to services</Link>
    <PageHeader eyebrow="Service management" title="Service Details" copy="Review and manage the service content and current listing status." />
    {success && <p className="success" role="status">{success}</p>}
    {actionError && <p className="error" role="alert">{actionError}</p>}
    <PageState loading={loading} error={error} empty={!service}>
      {service && <div className="admin-provider-detail">
        <section className="admin-panel admin-provider-identity">
          <header><div><p className="admin-kicker">Service listing</p><h2>{service.title}</h2><p>{provider?.businessName || `Provider ${shortId(service.providerId)}`}</p></div></header>
          <p>{service.description}</p>
          {!!service.skills.length && <ul className="admin-tags">{service.skills.map((skill) => <li key={skill}>{skill}</li>)}</ul>}
        </section>
        <section className="admin-panel">
          <header><div><p className="admin-kicker">Status overview</p><h2>Listing controls</h2></div></header>
          <dl className="admin-provider-detail-list"><div><dt>Status</dt><dd><StatusChip status={service.status} tone={SERVICE_STATUS_CHIP[service.status]} /></dd></div><div><dt>Price</dt><dd>{formatMinorCurrency(service.priceMinor, service.currency)}</dd></div><div><dt>Category</dt><dd>{category?.name || shortId(service.categoryId)}</dd></div></dl>
          <footer className="admin-row-actions admin-service-status-actions">
            {service.status !== 'active' && <button className="admin-primary-action" type="button" disabled={statusBusy} onClick={() => void changeStatus('active')}>{statusTarget === 'active' ? 'Activating…' : 'Activate'}</button>}
            {service.status !== 'draft' && <button className="admin-secondary-action" type="button" disabled={statusBusy} onClick={() => void changeStatus('draft')}>{statusTarget === 'draft' ? 'Updating…' : 'Move to Draft'}</button>}
            {service.status !== 'archived' && <button className="danger-action" type="button" disabled={statusBusy} onClick={() => void changeStatus('archived')}>{statusTarget === 'archived' ? 'Archiving…' : 'Archive'}</button>}
            {service.status !== 'inactive' && <button className="danger-action" type="button" disabled={statusBusy} onClick={() => void changeStatus('inactive')}>{statusTarget === 'inactive' ? 'Deactivating…' : 'Deactivate'}</button>}
          </footer>
        </section>
        <section className="admin-panel admin-provider-detail-wide">
          <header><div><p className="admin-kicker">Service content</p><h2>Edit listing details</h2></div></header>
          <form className="admin-service-form" onSubmit={saveService}>
            <label>Category<select value={form.categoryId} required onChange={(event) => setForm({ ...form, categoryId: event.target.value })}>{form.categoryId && !categories.some((item) => item.id === form.categoryId) && <option value={form.categoryId}>Current category ({shortId(form.categoryId)})</option>}<option value="">Select a category</option>{categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
            <label>Service name<input minLength={2} maxLength={160} required value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label>
            <label className="admin-service-form-wide">Description<textarea rows={6} maxLength={5000} required value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
            <label>Price<input type="number" min="0" step="any" required value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} /></label>
            <label>Currency<input minLength={3} maxLength={3} required value={form.currency} onChange={(event) => setForm({ ...form, currency: event.target.value.toUpperCase() })} /></label>
            <label className="admin-service-form-wide">Skills <span>Separate with commas</span><input value={form.skills} onChange={(event) => setForm({ ...form, skills: event.target.value })} /></label>
            <div className="admin-service-form-actions admin-service-form-wide"><button className="admin-primary-action" type="submit" disabled={saveBusy || statusBusy}>{saveBusy ? 'Saving…' : 'Save Changes'}</button></div>
          </form>
        </section>
        <section className="admin-panel admin-provider-detail-wide">
          <header><div><p className="admin-kicker">Service record</p><h2>Identifiers and dates</h2></div></header>
          <dl className="admin-provider-detail-grid"><div><dt>Service ID</dt><dd>{service.id}</dd></div><div><dt>Provider</dt><dd>{provider?.businessName || 'Name unavailable'}<br />{service.providerId}</dd></div><div><dt>Category</dt><dd>{category?.name || 'Name unavailable'}<br />{service.categoryId}</dd></div><div><dt>Created</dt><dd>{formatDate(service.createdAt)}</dd></div><div><dt>Last updated</dt><dd>{formatDate(service.updatedAt)}</dd></div><div><dt>Currency</dt><dd>{service.currency}</dd></div></dl>
        </section>
      </div>}
    </PageState>
  </div></main>;
}

function adminReadError(error: unknown, resource: string) {
  if (error instanceof ApiError) {
    if (error.status === 404) return `${resource} was not found or is unavailable through this endpoint.`;
    if (error.status === 403) return `You do not have permission to view ${resource.toLowerCase()}.`;
  }
  return messageForError(error);
}

// A request is isolated by its resource key, so URL changes never display old
// provider information while an effect for the new selection is starting.
function useAdminRead<T>(key: string, read: (signal: AbortSignal) => Promise<T>) {
  const [state, setState] = useState<{ key: string; data?: T; error: string; loading: boolean }>({ key, error: '', loading: !!key });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    setState({ key, error: '', loading: true });
    void read(controller.signal).then(data => {
      if (!controller.signal.aborted) setState({ key, data, error: '', loading: false });
    }).catch(error => {
      if (!controller.signal.aborted) setState({ key, error: adminReadError(error, key.startsWith('provider:') ? 'Provider profile' : 'Credential records'), loading: false });
    });
    return () => controller.abort();
    // The key includes every parameter that determines this read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);
  return { ...(state.key === key ? state : { loading: !!key, error: '', data: undefined }), retry: () => setAttempt(value => value + 1) };
}

function credentialDate(value: string | null) {
  if (!value) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(`${value}T00:00:00Z`);
    return Number.isNaN(date.valueOf()) ? '—' : new Intl.DateTimeFormat('en-AU', { dateStyle: 'medium', timeZone: 'UTC' }).format(date);
  }
  return formatDate(value);
}

function CredentialDetails({ credential }: { credential: AdminCredential }) {
  return <details><summary>View details<span className="sr-only"> for {credential.credentialName || credential.credentialTypeCode}</span></summary>
    <dl className="admin-credential-details">
      <div><dt>Credential ID</dt><dd>{credential.id}</dd></div>
      {credential.categoryId && <div><dt>Category ID</dt><dd>{credential.categoryId}</dd></div>}
      {credential.credentialNumber && <div><dt>Credential number</dt><dd>{credential.credentialNumber}</dd></div>}
      <div><dt>Visibility</dt><dd>{credential.isPublic ? 'Public' : 'Private'}</dd></div>
      <div><dt>Verified at</dt><dd>{formatDate(credential.verifiedAt)}</dd></div>
      {credential.rejectionReason && <div><dt>Returned rejection reason</dt><dd>{credential.rejectionReason}</dd></div>}
      <div><dt>Created</dt><dd>{formatDate(credential.createdAt)}</dd></div>
      <div><dt>Updated</dt><dd>{formatDate(credential.updatedAt)}</dd></div>
      {credential.originalFilename && <div><dt>Original file name</dt><dd>{credential.originalFilename}</dd></div>}
      {credential.mimeType && <div><dt>File type</dt><dd>{credential.mimeType}</dd></div>}
      {credential.sizeBytes != null && <div><dt>File size</dt><dd>{credential.sizeBytes} bytes</dd></div>}
    </dl>
  </details>;
}

export function AdminCredentialsPage() {
  const [search, setSearch] = useSearchParams();
  const providerId = search.get('providerId')?.trim() || '';
  const page = pageFrom(search.get('page'));
  const profile = useAdminRead(providerId ? `provider:${providerId}` : '', signal => providerApi.getAdminProfile(providerId, signal));
  const records = useAdminRead(providerId ? `credentials:${providerId}:${page}` : '', signal => adminCredentialsApi.credentials(providerId, page, signal));
  const listQuery = new URLSearchParams();
  if (search.has('listPage')) listQuery.set('page', String(pageFrom(search.get('listPage'))));
  const listQ = search.get('listQ')?.trim();
  if (listQ) listQuery.set('q', listQ);
  const listOperationalStatus = search.get('listOperationalStatus');
  if (PROVIDER_OPERATIONAL_STATUSES.includes(listOperationalStatus as AdminProviderOperationalStatus)) listQuery.set('operationalStatus', listOperationalStatus!);
  const listAccountStatus = search.get('listAccountStatus');
  if (CUSTOMER_STATUSES.includes(listAccountStatus as CustomerAccountStatus)) listQuery.set('accountStatus', listAccountStatus!);
  const listVerificationStatus = search.get('listVerificationStatus');
  if (PROVIDER_VERIFICATION_STATUSES.includes(listVerificationStatus as AdminProviderVerificationStatus)) listQuery.set('verificationStatus', listVerificationStatus!);
  const goToPage = (nextPage: number) => { const next = new URLSearchParams(search); next.set('page', String(nextPage)); setSearch(next); };
  const provider = profile.data?.provider;
  const credentials = records.data?.credentials || [];
  const today = new Date().toISOString().slice(0, 10);
  return <main className="admin-page"><div className="admin-shell admin-credentials">
    <PageHeader eyebrow="Admin workspace" title="Provider credential viewer" copy="View provider information and credential materials. Review decisions are not available in this workspace." />
    <Link className="admin-secondary-action" to={`/admin/providers${listQuery.size ? `?${listQuery}` : ''}`}>Back to provider list</Link>
    {!providerId ? <p className="admin-state">Please select a provider from the provider list.</p> : <>
      <section aria-label="Provider information">
        <PageState loading={profile.loading} error={profile.error} empty={false} retry={profile.retry}>
          {provider && <article className="admin-record-card"><h2>{provider.businessName}</h2><p>{provider.profileDescription || 'No profile description provided.'}</p>
            <dl className="admin-facts"><div><dt>Experience</dt><dd>{provider.experienceYears} years</dd></div><div><dt>Provider verification status</dt><dd><StatusChip status={provider.verificationStatus} /></dd></div></dl>
          </article>}
        </PageState>
      </section>
      <section aria-label="Credential records"><h2>Credential records</h2>
        <PageState loading={records.loading} error={records.error} empty={!credentials.length} retry={records.retry} emptyCopy="This provider has no credential records available to view.">
          <div className="admin-table-wrap" role="region" aria-label="Credential table, scroll horizontally on smaller screens" tabIndex={0}>
            <table className="admin-table admin-credential-table"><caption>Provider credential records — certificate status is separate from provider verification status.</caption><thead><tr><th scope="col">Credential / type</th><th scope="col">Issuer</th><th scope="col">Credential status</th><th scope="col">Issued</th><th scope="col">Expires</th><th scope="col">Details and material</th></tr></thead>
              <tbody>{credentials.map(credential => <tr key={credential.id}><td><strong>{credential.credentialName || 'Unnamed credential'}</strong><small>{readable(credential.credentialTypeCode)}</small></td><td>{credential.issuer || '—'}</td><td><StatusChip status={credential.verificationStatus} /></td><td>{credentialDate(credential.issueDate)}</td><td>{credentialDate(credential.expiryDate)}{credential.expiryDate && /^\d{4}-\d{2}-\d{2}$/.test(credential.expiryDate) && credential.expiryDate < today && <small>Expiry date has passed (UTC date). Status is unchanged.</small>}</td><td><CredentialDetails credential={credential} />
                {credential.originalFilename?.trim() ? <AdminCredentialFile key={`${providerId}:${page}:${credential.id}`} providerId={providerId} credential={credential} /> : <p>No accessible material information.</p>}
              </td></tr>)}</tbody>
            </table>
          </div>
          {records.data && <Pager pagination={records.data.pagination} onPage={goToPage} />}
        </PageState>
      </section>
    </>}
    <p className="admin-limit-note">Provider account, operational and verification states are separate from individual credential status. Empty credential records do not establish whether a verification application was submitted.</p>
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
