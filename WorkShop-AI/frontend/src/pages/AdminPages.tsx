import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { adminCustomerApi } from '../api/adminCustomer';
import { ApiError } from '../api/client';
import { providerApi } from '../api/provider';
import { paymentsApi } from '../api/payments';
import { useAuth } from '../auth/AuthContext';
import type { AdminCustomerDetail, AdminCustomerListItem, AdminProviderDetail, AdminProviderListItem, AdminProviderOperationalStatus, AdminProviderVerificationStatus, Credential, CustomerAccountStatus, MutableCustomerAccountStatus, Pagination, Payment, PaymentStatus, ProviderProfile, Service, ServiceStatus } from '../types/api';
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

  useEffect(() => setQuery(q), [q]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(''); setProviders([]);
    void providerApi.listAdminProfiles({ page, limit: 10, operationalStatus, accountStatus, verificationStatus, q: q || undefined, signal: controller.signal })
      .then((response) => { setProviders(response.providers); setPagination(response.pagination); })
      .catch((caught) => { if (!controller.signal.aborted) setError(messageForError(caught)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [accountStatus, operationalStatus, page, q, verificationStatus]);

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
    <PageState loading={loading} error={error} empty={!providers.length}>
      <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Provider</th><th>Operations</th><th>Account</th><th>Verification</th><th>Created</th><th>Actions</th></tr></thead><tbody>{providers.map((provider) => <tr key={provider.id}>
        <td><strong>{provider.businessName}</strong><small>{provider.ownerDisplayName}</small></td>
        <td><StatusChip status={provider.operationalStatus} tone={PROVIDER_STATUS_CHIP[provider.operationalStatus]} /></td>
        <td><StatusChip status={provider.accountStatus} tone={PROVIDER_STATUS_CHIP[provider.accountStatus]} /></td>
        <td><StatusChip status={provider.verificationStatus} tone={PROVIDER_STATUS_CHIP[provider.verificationStatus]} /></td>
        <td>{formatDate(provider.createdAt)}</td>
        <td><div className="admin-table-actions"><Link to={`/admin/providers/${encodeURIComponent(provider.id)}${listQuery ? `?${listQuery}` : ''}`}>View details</Link><Link to={`/admin/credentials?providerId=${encodeURIComponent(provider.id)}`}>Credentials</Link></div></td>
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
          <div className="admin-row-actions">{publicProfileAvailable && <Link className="admin-secondary-action" to={`/providers/${encodeURIComponent(provider.id)}`}>Open public profile</Link>}<Link className="admin-primary-action" to={`/admin/credentials?providerId=${encodeURIComponent(provider.id)}`}>View credentials</Link></div>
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
