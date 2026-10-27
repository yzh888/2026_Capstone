import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import i18n, { formatLocale } from '../i18n';
import { adminCustomerApi } from '../api/adminCustomer';
import { adminCredentialsApi, type AdminCredential } from '../api/adminCredentials';
import { ApiError } from '../api/client';
import { providerApi } from '../api/provider';
import { AdminCredentialFile } from './AdminCredentialFile';
import './adminCredentials.css';
import { paymentsApi } from '../api/payments';
import { bookingsApi } from '../api/bookings';
import { useAuth } from '../auth/AuthContext';
import type { AdminBookingTrend, AdminCustomerDetail, AdminCustomerListItem, AdminFinancialSummary, AdminFinancialTrend, AdminProviderDetail, AdminProviderListItem, AdminProviderOperationalStatus, AdminProviderVerificationStatus, AdminReportDays, Category, CustomerAccountStatus, MutableCustomerAccountStatus, Pagination, Payment, PaymentStatus, ProviderProfile, Service, ServiceStatus } from '../types/api';
import { formatMinorCurrency, formatMinorCurrencyExact } from '../utils/currency';
import { categoryLabel } from '../utils/category';
import { messageForError } from '../utils/errors';

const EMPTY_PAGE: Pagination = { page: 1, limit: 20, total: 0, totalPages: 1 };

function pageFrom(value: string | null) {
  const page = Number(value);
  return Number.isInteger(page) && page > 0 ? page : 1;
}

// Notices keep keys, raw errors and nested messages instead of text, so every
// part of a notice is translated again after a language switch.
type NoticeMessage = { key: string; values?: Record<string, string | number>; messages?: Record<string, NoticeMessage> } | { error: unknown };
type Notice = NoticeMessage | NoticeMessage[];

function messageText(message: NoticeMessage): string {
  if ('error' in message) return messageForError(message.error);
  const nested = Object.fromEntries(Object.entries(message.messages ?? {}).map(([name, part]) => [name, messageText(part)]));
  return i18n.t(message.key as never, { ...message.values, ...nested }) as string;
}

function noticeText(notice: Notice) {
  return (Array.isArray(notice) ? notice : [notice]).map(messageText).join(' ');
}

function readable(value: string) {
  return value.replace(/_/g, ' ');
}

function formatRating(value: number) {
  return new Intl.NumberFormat(formatLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value);
}

function formatDate(value: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? '—' : new Intl.DateTimeFormat(formatLocale(), { dateStyle: 'medium' }).format(date);
}

function shortId(value: string) {
  return value.length > 12 ? `${value.slice(0, 8)}…` : value;
}

function PageHeader({eyebrow,title,copy,actions}: {
  eyebrow: string;
  title: string;
  copy?: string;
  actions?: React.ReactNode;
}) {
  return (
    <header className="admin-page-header">
      <div>
        <p className="admin-kicker">{eyebrow}</p>
        <h1>{title}</h1>
        {copy && <p>{copy}</p>}
      </div>
      {actions}
    </header>
  );
}

function PageState({ loading, error, empty, children, retry, emptyCopy = 'No records match the current filter.' }: { loading: boolean; error: unknown; empty: boolean; children: React.ReactNode; retry?: () => void; emptyCopy?: string }) {
  const { t } = useTranslation();
  if (loading) return <div className="admin-state" role="status">{t('admin.state.loading')}</div>;
  if (error) return <div className="admin-state admin-state--error" role="alert"><p>{typeof error === 'string' ? error : messageForError(error)}</p>{retry && <button type="button" onClick={retry}>{t('admin.state.retry')}</button>}</div>;
  if (empty) return <div className="admin-state">{emptyCopy === 'No records match the current filter.' ? t('admin.state.empty') : emptyCopy}</div>;
  return <>{children}</>;
}

function Pager({ pagination, onPage }: { pagination: Pagination; onPage: (page: number) => void }) {
  const { t } = useTranslation();
  if (pagination.totalPages <= 1) return null;
  return <nav className="admin-pagination" aria-label={t('admin.pagination.label')}>
    <button type="button" disabled={pagination.page <= 1} onClick={() => onPage(pagination.page - 1)}>{t('admin.pagination.previous')}</button>
    <span>{t('admin.pagination.pageOf', { page: pagination.page, totalPages: pagination.totalPages })}</span>
    <button type="button" disabled={pagination.page >= pagination.totalPages} onClick={() => onPage(pagination.page + 1)}>{t('admin.pagination.next')}</button>
  </nav>;
}

function StatusChip({ status, tone = status }: { status: string; tone?: string }) {
  const keys = [`admin.status.verification.${status}`, `admin.status.service.${status}`, `admin.status.payment.${status}`, `admin.status.account.${status}`];
  const key = keys.find((candidate) => i18n.exists(candidate));
  return <span className={`status-chip ${tone}`}>{key ? i18n.t(key, { defaultValue: readable(status) }) : readable(status)}</span>;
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
    ? i18n.t('admin.customers.confirmSuspend', { name: customer.displayName, providerNote: hasProviderRole ? i18n.t('admin.customers.providerSuspendNote') : '' })
    : i18n.t('admin.customers.confirmReactivate', { name: customer.displayName, providerNote: hasProviderRole ? i18n.t('admin.customers.providerReactivateNote') : '' });
}

export function AdminCustomersPage() {
  const { t } = useTranslation();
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
  const [error, setError] = useState<unknown>(null);
  const [actionError, setActionError] = useState<Notice | null>(null);
  const [success, setSuccess] = useState<Notice | null>(null);
  const [busyCustomerIds, setBusyCustomerIds] = useState<Set<string>>(() => new Set());
  const [reloadVersion, setReloadVersion] = useState(0);
  const customerStatusLocks = useRef(new Set<string>());

  useEffect(() => setQuery(q), [q]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(null);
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
      .catch((caught) => { if (!controller.signal.aborted) setError(caught); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [page, q, reloadVersion, setSearch, status]);

  const applyFilters = (nextQuery: string, nextStatus?: CustomerAccountStatus) => {
    setActionError(null); setSuccess(null);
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
    setActionError(null); setSuccess(null);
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
    setActionError(null); setSuccess(null);
    try {
      const response = await adminCustomerApi.updateStatus(customer.id, { accountStatus: targetStatus });
      setCustomers((current) => current.map((item) => item.id === customer.id ? response.customer : item));
      setSuccess({ key: targetStatus === 'suspended' ? 'admin.customers.suspendedSuccess' : 'admin.customers.reactivatedSuccess', values: { name: customer.displayName } });
      setReloadVersion((current) => current + 1);
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === 'INVALID_STATUS_TRANSITION') {
        setActionError({ key: 'admin.customers.statusConflictList' });
        setReloadVersion((current) => current + 1);
      } else {
        setActionError({ error: caught });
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
    <PageHeader eyebrow={t('admin.workspace')} title={t('admin.customers.title')} copy={t('admin.customers.copy')} />
    <form className="admin-toolbar admin-customer-toolbar" onSubmit={submitSearch}>
      <label>{t('admin.customers.search')}<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('admin.customers.searchPlaceholder')} /></label>
      <label>{t('admin.customers.accountStatus')}<select value={status || ''} onChange={(event) => applyFilters(query, event.target.value ? event.target.value as CustomerAccountStatus : undefined)}><option value="">{t('admin.customers.allStatuses')}</option>{CUSTOMER_STATUSES.map((value) => <option key={value} value={value}>{t(`admin.status.account.${value}`)}</option>)}</select></label>
      <button className="admin-primary-action" type="submit">{t('admin.customers.search')}</button>
    </form>
    {success && <p className="success" role="status">{noticeText(success)}</p>}
    {actionError && <p className="error" role="alert">{noticeText(actionError)}</p>}
    <PageState loading={loading} error={error} empty={!customers.length}>
      <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>{t('admin.customers.columns.customer')}</th><th>{t('admin.customers.columns.account')}</th><th>{t('admin.customers.columns.roles')}</th><th>{t('admin.customers.columns.created')}</th><th>{t('admin.customers.columns.accountActions')}</th><th>{t('admin.customers.columns.action')}</th></tr></thead><tbody>{customers.map((customer) => {
        const targetStatus = nextCustomerAccountStatus(customer.accountStatus);
        const busy = busyCustomerIds.has(customer.id);
        return <tr key={customer.id}>
        <td><strong>{customer.displayName}</strong><small>{shortId(customer.id)}</small></td>
        <td><StatusChip status={customer.accountStatus} tone={CUSTOMER_STATUS_CHIP[customer.accountStatus]} /></td>
        <td>{customer.roles.length ? customer.roles.map((role) => t(`admin.status.role.${role}`)).join(', ') : t('admin.customers.none')}</td>
        <td>{formatDate(customer.createdAt)}</td>
        <td>{targetStatus ? <button className={customer.accountStatus === 'active' ? 'danger-action' : 'admin-primary-action'} type="button" disabled={busy} onClick={() => void updateCustomerStatus(customer)}>{busy ? customer.accountStatus === 'active' ? t('admin.customers.suspending') : t('admin.customers.reactivating') : customer.accountStatus === 'active' ? t('admin.customers.suspend') : t('admin.customers.reactivate')}</button> : '—'}</td>
        <td><div className="admin-table-actions"><Link to={`/admin/customers/${encodeURIComponent(customer.id)}${listQuery ? `?${listQuery}` : ''}`}>{t('admin.customers.viewDetails')}</Link></div></td>
      </tr>;})}</tbody></table></div>
      <Pager pagination={pagination} onPage={goToPage} />
    </PageState>
  </div></main>;
}

export function AdminCustomerDetailPage() {
  const { t } = useTranslation();
  const { customerId = '' } = useParams();
  const [search] = useSearchParams();
  const [customer, setCustomer] = useState<AdminCustomerDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [actionError, setActionError] = useState<Notice | null>(null);
  const [success, setSuccess] = useState<Notice | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);
  const statusUpdateLock = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(null); setActionError(null); setSuccess(null); setCustomer(null);
    void adminCustomerApi.get(customerId, controller.signal)
      .then((response) => setCustomer(response.customer))
      .catch((caught) => { if (!controller.signal.aborted) setError(caught); })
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
    setActionError(null);
    setSuccess(null);
    try {
      const response = await adminCustomerApi.updateStatus(customer.id, { accountStatus: targetStatus });
      setCustomer(response.customer);
      setSuccess({ key: targetStatus === 'suspended' ? 'admin.customerDetail.suspendedSuccess' : 'admin.customerDetail.reactivatedSuccess' });
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === 'INVALID_STATUS_TRANSITION') {
        const conflictMessage: NoticeMessage[] = [{ key: 'admin.customerDetail.statusConflict' }];
        try {
          const response = await adminCustomerApi.get(customer.id);
          setCustomer(response.customer);
          conflictMessage.push({ key: 'admin.customerDetail.latestLoaded' });
        } catch (refreshError) {
          conflictMessage.push({ key: 'admin.customerDetail.latestFailed', messages: { error: { error: refreshError } } });
        }
        setActionError(conflictMessage);
      } else {
        setActionError({ error: caught });
      }
    } finally {
      statusUpdateLock.current = false;
      setStatusBusy(false);
    }
  };

  const listQuery = search.toString();
  const canUpdateStatus = customer?.accountStatus === 'active' || customer?.accountStatus === 'suspended';
  return <main className="admin-page"><div className="admin-shell">
    <Link className="back-link" to={`/admin/customers${listQuery ? `?${listQuery}` : ''}`}>← {t('admin.customerDetail.back')}</Link>
    <PageHeader eyebrow={t('admin.workspace')} title={t('admin.customerDetail.title')} copy={t('admin.customerDetail.copy')} />
    {success && <p className="success" role="status">{noticeText(success)}</p>}
    {actionError && <p className="error" role="alert">{noticeText(actionError)}</p>}
    <PageState loading={loading} error={error} empty={!customer}>
      {customer && <div className="admin-provider-detail">
        <section className="admin-panel admin-provider-identity">
          <header><div><p className="admin-kicker">{t('admin.customerDetail.identity')}</p><h2>{customer.displayName}</h2><p>{customer.email}</p></div></header>
          <p>{t('admin.customerDetail.customerSince', { date: formatDate(customer.createdAt), roles: customer.roles.length ? customer.roles.map((role) => t(`admin.status.role.${role}`)).join(', ') : t('admin.customerDetail.noRoles') })}</p>
        </section>
        <section className="admin-panel">
          <header><div><p className="admin-kicker">{t('admin.customerDetail.overview')}</p><h2>{t('admin.customerDetail.standing')}</h2></div></header>
          <dl className="admin-provider-detail-list"><div><dt>{t('admin.customers.accountStatus')}</dt><dd><StatusChip status={customer.accountStatus} tone={CUSTOMER_STATUS_CHIP[customer.accountStatus]} /></dd></div><div><dt>{t('admin.customers.columns.roles')}</dt><dd>{customer.roles.length ? customer.roles.map((role) => t(`admin.status.role.${role}`)).join(', ') : t('admin.customers.none')}</dd></div></dl>
          {canUpdateStatus && <footer className="admin-row-actions"><button className={customer.accountStatus === 'active' ? 'danger-action' : 'admin-primary-action'} type="button" disabled={statusBusy} onClick={() => void updateAccountStatus()}>{statusBusy ? customer.accountStatus === 'active' ? t('admin.customers.suspending') : t('admin.customers.reactivating') : customer.accountStatus === 'active' ? t('admin.customers.suspend') : t('admin.customers.reactivate')}</button></footer>}
        </section>
        <section className="admin-panel admin-provider-detail-wide">
          <header><div><p className="admin-kicker">{t('admin.customerDetail.record')}</p><h2>{t('admin.customerDetail.recordDetails')}</h2></div></header>
          <dl className="admin-provider-detail-grid"><div><dt>{t('admin.customerDetail.customerId')}</dt><dd>{customer.id}</dd></div><div><dt>{t('admin.customers.columns.created')}</dt><dd>{formatDate(customer.createdAt)}</dd></div><div><dt>{t('admin.customerDetail.updated')}</dt><dd>{formatDate(customer.updatedAt)}</dd></div></dl>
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
  const { t } = useTranslation();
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
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => setQuery(q), [q]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(null); setProviders([]);
    void providerApi.listAdminProfiles({ page, limit: 10, operationalStatus, accountStatus, verificationStatus, q: q || undefined, signal: controller.signal })
      .then((response) => { if (!controller.signal.aborted) { setProviders(response.providers); setPagination(response.pagination); } })
      .catch((caught) => { if (!controller.signal.aborted) setError(caught); })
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
    <PageHeader eyebrow={t('admin.workspace')} title={t('admin.providers.title')} copy={t('admin.providers.managementCopy')} />
    <form className="admin-toolbar admin-provider-toolbar" onSubmit={submitSearch}>
      <label>{t('admin.providers.search')}<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('admin.providers.searchPlaceholder')} /></label>
      <label>{t('admin.providers.operationalStatus')}<select value={operationalStatus || ''} onChange={(event) => applyFilters({ nextOperationalStatus: event.target.value ? event.target.value as AdminProviderOperationalStatus : null })}><option value="">{t('admin.providers.allStatuses')}</option>{PROVIDER_OPERATIONAL_STATUSES.map((value) => <option key={value} value={value}>{t(`admin.status.account.${value}`, { defaultValue: readable(value) })}</option>)}</select></label>
      <label>{t('admin.providers.accountStatus')}<select value={accountStatus || ''} onChange={(event) => applyFilters({ nextAccountStatus: event.target.value ? event.target.value as CustomerAccountStatus : null })}><option value="">{t('admin.providers.allStatuses')}</option>{CUSTOMER_STATUSES.map((value) => <option key={value} value={value}>{t(`admin.status.account.${value}`)}</option>)}</select></label>
      <label>{t('admin.providers.verificationStatus')}<select value={verificationStatus || ''} onChange={(event) => applyFilters({ nextVerificationStatus: event.target.value ? event.target.value as AdminProviderVerificationStatus : null })}><option value="">{t('admin.providers.allStatuses')}</option>{PROVIDER_VERIFICATION_STATUSES.map((value) => <option key={value} value={value}>{t(`admin.status.verification.${value}`)}</option>)}</select></label>
      <button className="admin-primary-action" type="submit">{t('admin.providers.search')}</button>
    </form>
    <PageState loading={loading} error={error} empty={!providers.length} retry={() => setAttempt((value) => value + 1)}>
      <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>{t('admin.providers.columns.provider')}</th><th>{t('admin.providers.columns.operations')}</th><th>{t('admin.providers.columns.account')}</th><th>{t('admin.providers.columns.verification')}</th><th>{t('admin.providers.columns.created')}</th><th>{t('admin.providers.columns.actions')}</th></tr></thead><tbody>{providers.map((provider) => <tr key={provider.id}>
        <td><strong>{provider.businessName}</strong><small>{provider.ownerDisplayName}</small></td>
        <td><StatusChip status={provider.operationalStatus} tone={PROVIDER_STATUS_CHIP[provider.operationalStatus]} /></td>
        <td><StatusChip status={provider.accountStatus} tone={PROVIDER_STATUS_CHIP[provider.accountStatus]} /></td>
        <td><StatusChip status={provider.verificationStatus} tone={PROVIDER_STATUS_CHIP[provider.verificationStatus]} /></td>
        <td>{formatDate(provider.createdAt)}</td>
        <td><div className="admin-table-actions"><Link to={`/admin/providers/${encodeURIComponent(provider.id)}${listQuery ? `?${listQuery}` : ''}`}>{t('admin.providers.viewDetails')}</Link><Link to={providerCredentialsPath(provider.id, search)}>{t('admin.providers.credentials')}</Link></div></td>
      </tr>)}</tbody></table></div>
      <Pager pagination={pagination} onPage={goToPage} />
    </PageState>
    {!loading && !error && <p className="admin-limit-note">{t('admin.providers.matchingRecords', { total: pagination.total })}</p>}
  </div></main>;
}

export function AdminProviderDetailPage() {
  const { t } = useTranslation();
  const { providerId = '' } = useParams();
  const [search] = useSearchParams();
  const [provider, setProvider] = useState<AdminProviderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [actionError, setActionError] = useState<Notice | null>(null);
  const [success, setSuccess] = useState<Notice | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);
  const [publicProvider, setPublicProvider] = useState<ProviderProfile | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const statusUpdateLock = useRef(false);
  const avatarDeleteLock = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(null); setActionError(null); setSuccess(null); setProvider(null);
    void providerApi.getAdminProfile(providerId, controller.signal)
      .then((response) => setProvider(response.provider))
      .catch((caught) => { if (!controller.signal.aborted) setError(caught); })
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
      ? t('admin.providerDetail.confirmSuspend')
      : t('admin.providerDetail.confirmResume');
    if (!window.confirm(confirmation)) return;

    statusUpdateLock.current = true;
    setStatusBusy(true);
    setActionError(null);
    setSuccess(null);
    try {
      const response = await providerApi.updateAdminOperationalStatus(provider.id, { operationalStatus: targetStatus });
      setProvider(response.provider);
      setSuccess({ key: targetStatus === 'suspended' ? 'admin.providerDetail.suspendedSuccess' : 'admin.providerDetail.resumedSuccess' });
    } catch (caught) {
      if (caught instanceof ApiError && (caught.code === 'PROVIDER_STATE_CHANGED' || caught.status === 409)) {
        const conflictMessage: NoticeMessage[] = [{ key: 'admin.providerDetail.statusConflict' }];
        try {
          const response = await providerApi.getAdminProfile(provider.id);
          setProvider(response.provider);
          conflictMessage.push({ key: 'admin.providerDetail.latestLoaded' });
        } catch (refreshError) {
          conflictMessage.push({ key: 'admin.providerDetail.latestFailed', messages: { error: { error: refreshError } } });
        }
        setActionError(conflictMessage);
      } else {
        setActionError({ error: caught });
      }
    } finally {
      statusUpdateLock.current = false;
      setStatusBusy(false);
    }
  };

  const removeAvatar = async () => {
    if (!provider || !publicProvider?.profileImageUrl || avatarDeleteLock.current) return;
    const confirmation = t('admin.providerDetail.confirmRemoveAvatar', { name: provider.businessName });
    if (!window.confirm(confirmation)) return;

    avatarDeleteLock.current = true;
    setAvatarBusy(true);
    setActionError(null); setSuccess(null);
    try {
      const response = await providerApi.removeAvatar(provider.id);
      setPublicProvider(response.provider);
      setSuccess({ key: 'admin.providerDetail.avatarRemoved' });
    } catch (caught) {
      setActionError({ error: caught });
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
    <Link className="back-link" to={`/admin/providers${listQuery ? `?${listQuery}` : ''}`}>← {t('admin.providerDetail.back')}</Link>
    <PageHeader eyebrow={t('admin.providerDetail.eyebrow')} title={t('admin.providerDetail.title')} copy={t('admin.providerDetail.copy')} />
    {success && <p className="success" role="status">{noticeText(success)}</p>}
    {actionError && <p className="error" role="alert">{noticeText(actionError)}</p>}
    <PageState loading={loading} error={error} empty={!provider}>
      {provider && <div className="admin-provider-detail">
        <section className="admin-panel admin-provider-identity">
          <header><div><p className="admin-kicker">{t('admin.providerDetail.identity')}</p><h2>{provider.businessName}</h2><p>{provider.ownerDisplayName} · {provider.ownerEmail}</p></div></header>
          {publicProvider?.profileImageUrl && <div className="admin-provider-avatar"><img src={publicProvider.profileImageUrl} alt={t('admin.providerDetail.avatarAlt', { name: provider.businessName })} /><div><strong>{t('admin.providerDetail.currentAvatar')}</strong><p>{t('admin.providerDetail.publicImage')}</p></div><button className="danger-action" type="button" disabled={avatarBusy} onClick={() => void removeAvatar()}>{avatarBusy ? t('admin.providerDetail.removing') : t('admin.providerDetail.removeAvatar')}</button></div>}
          <p>{provider.profileDescription || t('admin.providers.noDescription')}</p>
          <div className="admin-row-actions">{publicProfileAvailable && <Link className="admin-secondary-action" to={`/providers/${encodeURIComponent(provider.id)}`}>{t('admin.providers.openPublicProfile')}</Link>}<Link className="admin-primary-action" to={providerCredentialsPath(provider.id, search)}>{t('admin.providerDetail.viewCredentials')}</Link></div>
        </section>
        <section className="admin-panel">
          <header><div><p className="admin-kicker">{t('admin.providerDetail.statusOverview')}</p><h2>{t('admin.providerDetail.currentStanding')}</h2></div></header>
          <dl className="admin-provider-detail-list">
            <div><dt>{t('admin.providers.operationalStatus')}</dt><dd><StatusChip status={provider.operationalStatus} tone={PROVIDER_STATUS_CHIP[provider.operationalStatus]} /></dd></div>
            <div><dt>{t('admin.providers.accountStatus')}</dt><dd><StatusChip status={provider.accountStatus} tone={PROVIDER_STATUS_CHIP[provider.accountStatus]} /></dd></div>
            <div><dt>{t('admin.providers.verificationStatus')}</dt><dd><StatusChip status={provider.verificationStatus} tone={PROVIDER_STATUS_CHIP[provider.verificationStatus]} /></dd></div>
            <div><dt>{t('admin.providerDetail.providerRole')}</dt><dd>{provider.hasProviderRole ? t('admin.providerDetail.assigned') : t('admin.providerDetail.missing')}</dd></div>
          </dl>
          <footer className="admin-row-actions"><button className={provider.operationalStatus === 'active' ? 'danger-action' : 'admin-primary-action'} type="button" disabled={statusBusy} onClick={() => void updateOperationalStatus()}>{statusBusy ? provider.operationalStatus === 'active' ? t('admin.providerDetail.suspending') : t('admin.providerDetail.resuming') : provider.operationalStatus === 'active' ? t('admin.providerDetail.suspendOperations') : t('admin.providerDetail.resumeOperations')}</button></footer>
        </section>
        <section className="admin-panel admin-provider-detail-wide">
          <header><div><p className="admin-kicker">{t('admin.providerDetail.businessRecord')}</p><h2>{t('admin.providerDetail.recordDetails')}</h2></div></header>
          <dl className="admin-provider-detail-grid">
            <div><dt>{t('admin.providers.experience')}</dt><dd>{t('admin.providers.experienceYears', { years: provider.experienceYears })}</dd></div>
            <div><dt>{t('admin.providers.rating')}</dt><dd>{provider.ratingCount ? t('admin.providerDetail.ratingReviews', { average: formatRating(provider.ratingAverage), count: provider.ratingCount }) : t('admin.providers.noRatings')}</dd></div>
            <div><dt>{t('admin.providers.providerId')}</dt><dd>{provider.id}</dd></div>
            <div><dt>{t('admin.providers.userId')}</dt><dd>{provider.userId}</dd></div>
            <div><dt>{t('admin.providerDetail.created')}</dt><dd>{formatDate(provider.createdAt)}</dd></div>
            <div><dt>{t('admin.providerDetail.updated')}</dt><dd>{formatDate(provider.updatedAt)}</dd></div>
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
  const { t } = useTranslation();
  const [search, setSearch] = useSearchParams();
  const page = pageFrom(search.get('page'));
  const rawStatus = search.get('status');
  const status: ServiceStatus = SERVICE_STATUSES.includes(rawStatus as ServiceStatus) ? rawStatus as ServiceStatus : 'active';
  const categoryId = search.get('categoryId') || '';
  const providerId = search.get('providerId') || '';
  const [services, setServices] = useState<Service[]>([]);
  const [pagination, setPagination] = useState(EMPTY_PAGE);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [actionError, setActionError] = useState<Notice | null>(null);
  const [success, setSuccess] = useState<Notice | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryError, setCategoryError] = useState<unknown>(null);
  const [providerQuery, setProviderQuery] = useState('');
  const [providerResults, setProviderResults] = useState<AdminProviderListItem[]>([]);
  const [selectedProvider, setSelectedProvider] = useState<AdminProviderListItem | null>(null);
  const [providerNames, setProviderNames] = useState<Record<string, string>>({});
  const [providerSearchLoading, setProviderSearchLoading] = useState(false);
  const [providerSearchError, setProviderSearchError] = useState<Notice | null>(null);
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
      .catch((caught) => { if (!controller.signal.aborted) setCategoryError(caught); });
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
          setProviderSearchError({ key: 'admin.services.providerRestoreFailed', messages: { error: { error: caught } } });
        }
      });
    return () => controller.abort();
  }, [providerId, providerResults]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(null); setServices([]);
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
      .catch((caught) => { if (!controller.signal.aborted) setError(caught); })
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
    setActionError(null); setSuccess(null);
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
      setProviderSearchError({ key: 'admin.services.providerSearchRequired' });
      return;
    }
    providerSearchController.current?.abort();
    const controller = new AbortController();
    providerSearchController.current = controller;
    const sequence = ++providerSearchSequence.current;
    setProviderSearchLoading(true); setProviderSearchError(null); setShowProviderResults(true);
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
        setProviderSearchError({ error: caught });
      }
    } finally {
      if (!controller.signal.aborted && sequence === providerSearchSequence.current) setProviderSearchLoading(false);
    }
  };

  const chooseProvider = (provider: AdminProviderListItem) => {
    setSelectedProvider(provider); setProviderQuery(provider.businessName);
    setShowProviderResults(false); setProviderSearchError(null);
    setProviderNames((current) => ({ ...current, [provider.id]: provider.businessName }));
    applyFilters({ nextProviderId: provider.id });
  };

  const clearProvider = () => {
    providerSearchController.current?.abort();
    setSelectedProvider(null); setProviderQuery(''); setProviderResults([]);
    setShowProviderResults(false); setProviderSearchError(null);
    applyFilters({ nextProviderId: '' });
  };

  const goToPage = (nextPage: number) => {
    const next = new URLSearchParams(search);
    next.set('status', status); next.set('page', String(nextPage));
    setSearch(next);
  };

  const deactivateService = async (service: Service) => {
    if (service.status !== 'active' || deactivateLocks.current.has(service.id)) return;
    if (!window.confirm(t('admin.services.confirmDeactivate', { title: service.title }))) return;
    deactivateLocks.current.add(service.id);
    setBusyServiceIds((current) => new Set(current).add(service.id));
    setActionError(null); setSuccess(null);
    try {
      await providerApi.deactivateService(service.id);
      setSuccess({ key: 'admin.services.deactivatedSuccess', values: { title: service.title } });
      setReloadVersion((current) => current + 1);
    } catch (caught) {
      setActionError({ error: caught });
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
  const categoryName = (id: string) => {
    const category = categories.find((item) => item.id === id);
    return category ? categoryLabel(category.name, category.slug) : t('admin.services.categoryFallback', { id: shortId(id) });
  };
  const providerName = (id: string) => providerNames[id] || t('admin.services.providerFallback', { id: shortId(id) });

  return <main className="admin-page"><div className="admin-shell">
    <PageHeader eyebrow={t('admin.workspace')} title={t('admin.services.managementTitle')} copy={t('admin.services.managementCopy')} />
    {success && <p className="success" role="status">{noticeText(success)}</p>}
    {actionError && <p className="error" role="alert">{noticeText(actionError)}</p>}
    <form className="admin-toolbar admin-service-toolbar" onSubmit={searchProviders}>
      <label>{t('admin.services.statusGroup')}<select value={status} onChange={(event) => applyFilters({ nextStatus: event.target.value as ServiceStatus })}>{SERVICE_STATUSES.map((value) => <option key={value} value={value}>{t(`admin.status.service.${value}`)}</option>)}</select></label>
      <label>{t('admin.services.category')}<select value={categoryId} onChange={(event) => applyFilters({ nextCategoryId: event.target.value })}><option value="">{t('admin.services.allCategories')}</option>{categoryId && !categories.some((category) => category.id === categoryId) && <option value={categoryId}>{t('admin.services.selectedCategory', { id: shortId(categoryId) })}</option>}{categories.map((category) => <option key={category.id} value={category.id}>{categoryLabel(category.name, category.slug)}</option>)}</select></label>
      <div className="admin-provider-filter">
        <label>{t('admin.services.providerSearch')}<input type="search" value={providerQuery} onChange={(event) => setProviderQuery(event.target.value)} placeholder={t('admin.services.providerSearchPlaceholder')} /></label>
        <button className="admin-secondary-action" type="submit" disabled={providerSearchLoading}>{providerSearchLoading ? t('admin.services.searching') : t('admin.services.findProvider')}</button>
        {selectedProvider && <div className="admin-selected-provider"><span><strong>{selectedProvider.businessName}</strong><small>{selectedProvider.ownerDisplayName}</small></span><button type="button" onClick={clearProvider}>{t('admin.services.clear')}</button></div>}
        {showProviderResults && <div className="admin-provider-results" role="listbox" aria-label={t('admin.services.providerResults')}>
          {providerSearchLoading ? <p>{t('admin.services.searchingProviders')}</p> : providerSearchError ? <p className="error">{noticeText(providerSearchError)}</p> : providerResults.length ? providerResults.map((provider) => <button type="button" role="option" aria-selected={provider.id === providerId} key={provider.id} onClick={() => chooseProvider(provider)}><strong>{provider.businessName}</strong><small>{provider.ownerDisplayName} · {shortId(provider.id)}</small></button>) : <p>{t('admin.services.noProviders')}</p>}
        </div>}
      </div>
    </form>
    {categoryError != null && <p className="error" role="alert">{t('admin.services.categoriesFailed', { error: messageForError(categoryError) })}</p>}
    <PageState loading={loading} error={error} empty={!services.length}>
      <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>{t('admin.services.columns.serviceProvider')}</th><th>{t('admin.services.category')}</th><th>{t('admin.services.columns.status')}</th><th>{t('admin.services.price')}</th><th>{t('admin.services.columns.actions')}</th><th>{t('admin.services.columns.deactivate')}</th></tr></thead><tbody>{services.map((service) => <tr key={service.id}>
        <td><strong>{service.title}</strong><small>{providerName(service.providerId)}</small></td>
        <td>{categoryName(service.categoryId)}</td>
        <td><StatusChip status={service.status} tone={SERVICE_STATUS_CHIP[service.status]} /></td>
        <td>{formatMinorCurrency(service.priceMinor, service.currency)}</td>
        <td><div className="admin-table-actions"><Link to={`/admin/services/${encodeURIComponent(service.id)}?${listQuery}`}>{t('admin.services.viewDetails')}</Link></div></td>
        <td>{service.status === 'active' ? <button className="danger-action" type="button" disabled={busyServiceIds.has(service.id)} onClick={() => void deactivateService(service)}>{busyServiceIds.has(service.id) ? t('admin.services.deactivating') : t('admin.services.deactivate')}</button> : '—'}</td>
      </tr>)}</tbody></table></div>
      <Pager pagination={pagination} onPage={goToPage} />
    </PageState>
    {!loading && !error && <p className="admin-limit-note">{t('admin.services.matchingRecords', { total: pagination.total, status: t(`admin.status.service.${status}`) })}</p>}
  </div></main>;
}

export function AdminServiceDetailPage() {
  const { t } = useTranslation();
  const { serviceId = '' } = useParams();
  const [search] = useSearchParams();
  const [service, setService] = useState<Service | null>(null);
  const [provider, setProvider] = useState<AdminProviderDetail | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [actionError, setActionError] = useState<Notice | null>(null);
  const [success, setSuccess] = useState<Notice | null>(null);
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
    setLoading(true); setError(null);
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
    }).catch((caught) => { if (!controller.signal.aborted) setError(caught); })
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
    if (title.length < 2 || title.length > 160) { setActionError({ key: 'admin.serviceDetail.validation.name' }); return; }
    if (!description || description.length > 5000) { setActionError({ key: 'admin.serviceDetail.validation.description' }); return; }
    if (!form.categoryId) { setActionError({ key: 'admin.serviceDetail.validation.category' }); return; }
    if (!/^[A-Z]{3}$/.test(currency)) { setActionError({ key: 'admin.serviceDetail.validation.currency' }); return; }
    if (!Number.isFinite(price) || price < 0) { setActionError({ key: 'admin.serviceDetail.validation.price' }); return; }
    if (skills.length > 30 || skills.some((skill) => skill.length > 80)) { setActionError({ key: 'admin.serviceDetail.validation.skills' }); return; }

    const priceMinor = Math.round(price * (10 ** currencyFractionDigits(currency)));
    if (!Number.isSafeInteger(priceMinor)) { setActionError({ key: 'admin.serviceDetail.validation.priceRange' }); return; }

    saveLock.current = true; setSaveBusy(true); setActionError(null); setSuccess(null);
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
      setSuccess({ key: 'admin.serviceDetail.saved' });
    } catch (caught) {
      setActionError({ error: caught });
    } finally {
      saveLock.current = false; setSaveBusy(false);
    }
  };

  const changeStatus = async (targetStatus: ServiceStatus) => {
    if (!service || targetStatus === service.status || statusLock.current) return;
    if (!window.confirm(t(`admin.serviceDetail.confirm.${targetStatus}`, { title: service.title }))) return;

    statusLock.current = true; setStatusBusy(true); setStatusTarget(targetStatus); setActionError(null); setSuccess(null);
    try {
      const response = targetStatus === 'inactive'
        ? await providerApi.deactivateService(service.id)
        : await providerApi.updateService(service.id, { status: targetStatus });
      setService(response.service); loadForm(response.service);
      setSuccess({ key: 'admin.serviceDetail.statusChanged', messages: { status: { key: `admin.status.service.${response.service.status}` } } });
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 409) {
        setActionError({ key: 'admin.serviceDetail.conflict', messages: { error: { error: caught } } });
        setReloadVersion((current) => current + 1);
      } else {
        setActionError({ error: caught });
      }
    } finally {
      statusLock.current = false; setStatusBusy(false); setStatusTarget(null);
    }
  };

  const listQuery = search.toString();
  const category = service ? categories.find((item) => item.id === service.categoryId) : undefined;
  return <main className="admin-page"><div className="admin-shell">
    <Link className="back-link" to={`/admin/services${listQuery ? `?${listQuery}` : ''}`}>← {t('admin.serviceDetail.back')}</Link>
    <PageHeader eyebrow={t('admin.serviceDetail.eyebrow')} title={t('admin.serviceDetail.title')} copy={t('admin.serviceDetail.copy')} />
    {success && <p className="success" role="status">{noticeText(success)}</p>}
    {actionError && <p className="error" role="alert">{noticeText(actionError)}</p>}
    <PageState loading={loading} error={error} empty={!service}>
      {service && <div className="admin-provider-detail">
        <section className="admin-panel admin-provider-identity">
          <header><div><p className="admin-kicker">{t('admin.serviceDetail.listing')}</p><h2>{service.title}</h2><p>{provider?.businessName || t('admin.services.providerFallback', { id: shortId(service.providerId) })}</p></div></header>
          <p>{service.description}</p>
          {!!service.skills.length && <ul className="admin-tags">{service.skills.map((skill) => <li key={skill}>{skill}</li>)}</ul>}
        </section>
        <section className="admin-panel">
          <header><div><p className="admin-kicker">{t('admin.serviceDetail.statusOverview')}</p><h2>{t('admin.serviceDetail.controls')}</h2></div></header>
          <dl className="admin-provider-detail-list"><div><dt>{t('admin.services.columns.status')}</dt><dd><StatusChip status={service.status} tone={SERVICE_STATUS_CHIP[service.status]} /></dd></div><div><dt>{t('admin.services.price')}</dt><dd>{formatMinorCurrency(service.priceMinor, service.currency)}</dd></div><div><dt>{t('admin.services.category')}</dt><dd>{category ? categoryLabel(category.name, category.slug) : shortId(service.categoryId)}</dd></div></dl>
          <footer className="admin-row-actions admin-service-status-actions">
            {service.status !== 'active' && <button className="admin-primary-action" type="button" disabled={statusBusy} onClick={() => void changeStatus('active')}>{statusTarget === 'active' ? t('admin.serviceDetail.activating') : t('admin.serviceDetail.activate')}</button>}
            {service.status !== 'draft' && <button className="admin-secondary-action" type="button" disabled={statusBusy} onClick={() => void changeStatus('draft')}>{statusTarget === 'draft' ? t('admin.serviceDetail.updating') : t('admin.serviceDetail.moveDraft')}</button>}
            {service.status !== 'archived' && <button className="danger-action" type="button" disabled={statusBusy} onClick={() => void changeStatus('archived')}>{statusTarget === 'archived' ? t('admin.serviceDetail.archiving') : t('admin.serviceDetail.archive')}</button>}
            {service.status !== 'inactive' && <button className="danger-action" type="button" disabled={statusBusy} onClick={() => void changeStatus('inactive')}>{statusTarget === 'inactive' ? t('admin.services.deactivating') : t('admin.services.deactivate')}</button>}
          </footer>
        </section>
        <section className="admin-panel admin-provider-detail-wide">
          <header><div><p className="admin-kicker">{t('admin.serviceDetail.content')}</p><h2>{t('admin.serviceDetail.edit')}</h2></div></header>
          <form className="admin-service-form" onSubmit={saveService}>
            <label>{t('admin.services.category')}<select value={form.categoryId} required onChange={(event) => setForm({ ...form, categoryId: event.target.value })}>{form.categoryId && !categories.some((item) => item.id === form.categoryId) && <option value={form.categoryId}>{t('admin.serviceDetail.currentCategory', { id: shortId(form.categoryId) })}</option>}<option value="">{t('admin.serviceDetail.selectCategory')}</option>{categories.map((item) => <option key={item.id} value={item.id}>{categoryLabel(item.name, item.slug)}</option>)}</select></label>
            <label>{t('admin.serviceDetail.name')}<input minLength={2} maxLength={160} required value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label>
            <label className="admin-service-form-wide">{t('admin.serviceDetail.description')}<textarea rows={6} maxLength={5000} required value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
            <label>{t('admin.services.price')}<input type="number" min="0" step="any" required value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} /></label>
            <label>{t('admin.serviceDetail.currency')}<input minLength={3} maxLength={3} required value={form.currency} onChange={(event) => setForm({ ...form, currency: event.target.value.toUpperCase() })} /></label>
            <label className="admin-service-form-wide">{t('admin.serviceDetail.skills')} <span>{t('admin.serviceDetail.skillsHint')}</span><input value={form.skills} onChange={(event) => setForm({ ...form, skills: event.target.value })} /></label>
            <div className="admin-service-form-actions admin-service-form-wide"><button className="admin-primary-action" type="submit" disabled={saveBusy || statusBusy}>{saveBusy ? t('admin.serviceDetail.saving') : t('admin.serviceDetail.save')}</button></div>
          </form>
        </section>
        <section className="admin-panel admin-provider-detail-wide">
          <header><div><p className="admin-kicker">{t('admin.serviceDetail.record')}</p><h2>{t('admin.serviceDetail.identifiers')}</h2></div></header>
          <dl className="admin-provider-detail-grid"><div><dt>{t('admin.serviceDetail.serviceId')}</dt><dd>{service.id}</dd></div><div><dt>{t('admin.services.provider')}</dt><dd>{provider?.businessName || t('admin.serviceDetail.nameUnavailable')}<br />{service.providerId}</dd></div><div><dt>{t('admin.services.category')}</dt><dd>{category ? categoryLabel(category.name, category.slug) : t('admin.serviceDetail.nameUnavailable')}<br />{service.categoryId}</dd></div><div><dt>{t('admin.providerDetail.created')}</dt><dd>{formatDate(service.createdAt)}</dd></div><div><dt>{t('admin.providerDetail.updated')}</dt><dd>{formatDate(service.updatedAt)}</dd></div><div><dt>{t('admin.serviceDetail.currency')}</dt><dd>{service.currency}</dd></div></dl>
        </section>
      </div>}
    </PageState>
  </div></main>;
}

function adminReadError(error: unknown, resource: 'profile' | 'records'): NoticeMessage {
  if (error instanceof ApiError) {
    if (error.status === 404) return { key: `admin.credentials.readErrors.${resource}NotFound` };
    if (error.status === 403) return { key: `admin.credentials.readErrors.${resource}Forbidden` };
  }
  return { error };
}

// A request is isolated by its resource key, so URL changes never display old
// provider information while an effect for the new selection is starting.
function useAdminRead<T>(key: string, read: (signal: AbortSignal) => Promise<T>) {
  const [state, setState] = useState<{ key: string; data?: T; error: NoticeMessage | null; loading: boolean }>({ key, error: null, loading: !!key });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    setState({ key, error: null, loading: true });
    void read(controller.signal).then(data => {
      if (!controller.signal.aborted) setState({ key, data, error: null, loading: false });
    }).catch(error => {
      if (!controller.signal.aborted) setState({ key, error: adminReadError(error, key.startsWith('provider:') ? 'profile' : 'records'), loading: false });
    });
    return () => controller.abort();
    // The key includes every parameter that determines this read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);
  return { ...(state.key === key ? state : { loading: !!key, error: null, data: undefined }), retry: () => setAttempt(value => value + 1) };
}

function credentialDate(value: string | null) {
  if (!value) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(`${value}T00:00:00Z`);
    return Number.isNaN(date.valueOf()) ? '—' : new Intl.DateTimeFormat(formatLocale(), { dateStyle: 'medium', timeZone: 'UTC' }).format(date);
  }
  return formatDate(value);
}

function CredentialDetails({ credential }: { credential: AdminCredential }) {
  const { t } = useTranslation();
  return <details><summary>{t('admin.credentials.viewDetails')}<span className="sr-only"> {t('admin.credentials.forCredential', { name: credential.credentialName || credential.credentialTypeCode })}</span></summary>
    <dl className="admin-credential-details">
      <div><dt>{t('admin.credentials.credentialId')}</dt><dd>{credential.id}</dd></div>
      {credential.categoryId && <div><dt>{t('admin.credentials.categoryId')}</dt><dd>{credential.categoryId}</dd></div>}
      {credential.credentialNumber && <div><dt>{t('admin.credentials.credentialNumber')}</dt><dd>{credential.credentialNumber}</dd></div>}
      <div><dt>{t('admin.credentials.visibility')}</dt><dd>{credential.isPublic ? t('admin.credentials.public') : t('admin.credentials.private')}</dd></div>
      <div><dt>{t('admin.credentials.verifiedAt')}</dt><dd>{formatDate(credential.verifiedAt)}</dd></div>
      {credential.rejectionReason && <div><dt>{t('admin.credentials.rejectionReason')}</dt><dd>{credential.rejectionReason}</dd></div>}
      <div><dt>{t('admin.credentials.created')}</dt><dd>{formatDate(credential.createdAt)}</dd></div>
      <div><dt>{t('admin.credentials.updated')}</dt><dd>{formatDate(credential.updatedAt)}</dd></div>
      {credential.originalFilename && <div><dt>{t('admin.credentials.originalFilename')}</dt><dd>{credential.originalFilename}</dd></div>}
      {credential.mimeType && <div><dt>{t('admin.credentials.fileType')}</dt><dd>{credential.mimeType}</dd></div>}
      {credential.sizeBytes != null && <div><dt>{t('admin.credentials.fileSize')}</dt><dd>{t('admin.credentials.bytes', { count: credential.sizeBytes })}</dd></div>}
    </dl>
  </details>;
}

export function AdminCredentialsPage() {
  const { t } = useTranslation();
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
    <PageHeader eyebrow={t('admin.workspace')} title={t('admin.credentials.viewerTitle')} copy={t('admin.credentials.viewerCopy')} />
    <Link className="admin-secondary-action" to={`/admin/providers${listQuery.size ? `?${listQuery}` : ''}`}>{t('admin.credentials.backToProviders')}</Link>
    {!providerId ? <p className="admin-state">{t('admin.credentials.selectFromProviders')}</p> : <>
      <section aria-label={t('admin.credentials.providerInformation')}>
        <PageState loading={profile.loading} error={profile.error && messageText(profile.error)} empty={false} retry={profile.retry}>
          {provider && <article className="admin-record-card"><h2>{provider.businessName}</h2><p>{provider.profileDescription || t('admin.providers.noDescription')}</p>
            <dl className="admin-facts"><div><dt>{t('admin.providers.experience')}</dt><dd>{t('admin.providers.experienceYears', { years: provider.experienceYears })}</dd></div><div><dt>{t('admin.credentials.providerVerificationStatus')}</dt><dd><StatusChip status={provider.verificationStatus} /></dd></div></dl>
          </article>}
        </PageState>
      </section>
      <section aria-label={t('admin.credentials.records')}><h2>{t('admin.credentials.records')}</h2>
        <PageState loading={records.loading} error={records.error && messageText(records.error)} empty={!credentials.length} retry={records.retry} emptyCopy={t('admin.credentials.emptyForProvider')}>
          <div className="admin-table-wrap" role="region" aria-label={t('admin.credentials.tableRegion')} tabIndex={0}>
            <table className="admin-table admin-credential-table"><caption>{t('admin.credentials.caption')}</caption><thead><tr><th scope="col">{t('admin.credentials.columns.credential')}</th><th scope="col">{t('admin.credentials.columns.issuer')}</th><th scope="col">{t('admin.credentials.columns.status')}</th><th scope="col">{t('admin.credentials.columns.issued')}</th><th scope="col">{t('admin.credentials.columns.expires')}</th><th scope="col">{t('admin.credentials.columns.details')}</th></tr></thead>
              <tbody>{credentials.map(credential => <tr key={credential.id}><td><strong>{credential.credentialName || t('admin.credentials.unnamed')}</strong><small>{t(`admin.credentialTypes.${credential.credentialTypeCode}`, { defaultValue: readable(credential.credentialTypeCode) })}</small></td><td>{credential.issuer || '—'}</td><td><StatusChip status={credential.verificationStatus} /></td><td>{credentialDate(credential.issueDate)}</td><td>{credentialDate(credential.expiryDate)}{credential.expiryDate && /^\d{4}-\d{2}-\d{2}$/.test(credential.expiryDate) && credential.expiryDate < today && <small>{t('admin.credentials.expiredNote')}</small>}</td><td><CredentialDetails credential={credential} />
                {credential.originalFilename?.trim() ? <AdminCredentialFile key={`${providerId}:${page}:${credential.id}`} providerId={providerId} credential={credential} /> : <p>{t('admin.credentials.noMaterial')}</p>}
              </td></tr>)}</tbody>
            </table>
          </div>
          {records.data && <Pager pagination={records.data.pagination} onPage={goToPage} />}
        </PageState>
      </section>
    </>}
    <p className="admin-limit-note">{t('admin.credentials.viewerLimitNote')}</p>
  </div></main>;
}

const PAYMENT_STATUSES: PaymentStatus[] = ['pending', 'authorized', 'succeeded', 'failed', 'refunded', 'cancelled'];
const PAYMENT_CHIP: Record<PaymentStatus, string> = { pending: 'pending', authorized: 'confirmed', succeeded: 'completed', failed: 'rejected', refunded: 'inactive', cancelled: 'cancelled' };
const REPORT_DAYS: AdminReportDays[] = [7, 30, 90];

type ChartPoint = { date: string; value: number | string };

function chartCeiling(maximum: bigint) {
  if (maximum <= 0n) return 1n;
  const magnitude = 10n ** BigInt(maximum.toString().length - 1);
  const leading = (maximum + magnitude - 1n) / magnitude;
  const factor = leading <= 1n ? 1n : leading <= 2n ? 2n : leading <= 5n ? 5n : 10n;
  return factor * magnitude;
}

function chartTicks(maximum: bigint, integerTicks: boolean) {
  if (integerTicks && maximum <= 4n) return Array.from({ length: Number(maximum) + 1 }, (_, index) => BigInt(index));
  const ceiling = chartCeiling(maximum);
  return [...new Set(Array.from({ length: 5 }, (_, index) => (ceiling * BigInt(index)) / 4n).map(String))].map(BigInt);
}

function chartDate(value: string) {
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(parsed.valueOf()) ? value : new Intl.DateTimeFormat(formatLocale(), { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(parsed);
}

function AdminLineChart({ data, formatValue, label, compact = false, integerTicks = false }: {
  data: ChartPoint[];
  formatValue: (value: string) => string;
  label: string;
  compact?: boolean;
  integerTicks?: boolean;
}) {
  const width = 760;
  const height = compact ? 170 : 170;
  const inset = { top: 18, right: 22, bottom: 42, left: 96 };
  const plotWidth = width - inset.left - inset.right;
  const plotHeight = height - inset.top - inset.bottom;
  const values = data.map((point) => BigInt(point.value));
  const maximum = values.reduce((largest, value) => value > largest ? value : largest, 0n);
  const ceiling = chartCeiling(maximum);
  const y = (value: bigint) => inset.top + plotHeight - (Number((value * 10000n) / ceiling) / 10000) * plotHeight;
  const x = (index: number) => inset.left + (data.length <= 1 ? plotWidth / 2 : (index / (data.length - 1)) * plotWidth);
  const path = data.map((point, index) => `${index ? 'L' : 'M'} ${x(index).toFixed(2)} ${y(BigInt(point.value)).toFixed(2)}`).join(' ');
  const ticks = chartTicks(maximum, integerTicks);
  const labelIndexes = [...new Set([0, Math.floor((data.length - 1) / 4), Math.floor((data.length - 1) / 2), Math.floor(((data.length - 1) * 3) / 4), data.length - 1])];

  return <div className={`admin-line-chart${compact ? ' admin-line-chart--compact' : ''}`}>
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
      {ticks.map((tick) => <g key={tick.toString()}>
        <line className="admin-chart-gridline" x1={inset.left} x2={width - inset.right} y1={y(tick)} y2={y(tick)} />
        <text className="admin-chart-axis-label" x={inset.left - 12} y={y(tick) + 4} textAnchor="end">{formatValue(tick.toString())}</text>
      </g>)}
      <line className="admin-chart-axis" x1={inset.left} x2={inset.left} y1={inset.top} y2={height - inset.bottom} />
      <line className="admin-chart-axis" x1={inset.left} x2={width - inset.right} y1={height - inset.bottom} y2={height - inset.bottom} />
      <path className="admin-chart-line" d={path} />
      {labelIndexes.map((index) => <text className="admin-chart-axis-label" key={data[index].date} x={x(index)} y={height - 14} textAnchor={index === 0 ? 'start' : index === data.length - 1 ? 'end' : 'middle'}>{chartDate(data[index].date)}</text>)}
    </svg>
    <ul className="sr-only">{data.map((point) => <li key={point.date}>{chartDate(point.date)}: {formatValue(String(point.value))}</li>)}</ul>
  </div>;
}

function processorName(processor: string) {
  if (processor === 'stripe') return 'Stripe';
  if (processor === 'workshop_ai_mock') return i18n.t('admin.payments.mockProcessor');
  return readable(processor);
}

export function AdminPaymentsPage() {
  const { t } = useTranslation();
  const [search, setSearch] = useSearchParams();
  const page = pageFrom(search.get('page'));
  const rawStatus = search.get('status');
  const status = PAYMENT_STATUSES.includes(rawStatus as PaymentStatus) ? rawStatus as PaymentStatus : undefined;
  const [payments, setPayments] = useState<Payment[]>([]);
  const [pagination, setPagination] = useState(EMPTY_PAGE);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [currencies, setCurrencies] = useState<string[]>([]);
  const [currency, setCurrency] = useState('');
  const [days, setDays] = useState<AdminReportDays>(30);
  const [currencyLoading, setCurrencyLoading] = useState(true);
  const [currencyError, setCurrencyError] = useState('');
  const [currencyAttempt, setCurrencyAttempt] = useState(0);
  const [summary, setSummary] = useState<AdminFinancialSummary | null>(null);
  const [financialTrend, setFinancialTrend] = useState<AdminFinancialTrend | null>(null);
  const [financialLoading, setFinancialLoading] = useState(false);
  const [financialError, setFinancialError] = useState('');
  const [financialAttempt, setFinancialAttempt] = useState(0);
  const [bookingTrend, setBookingTrend] = useState<AdminBookingTrend | null>(null);
  const [bookingLoading, setBookingLoading] = useState(true);
  const [bookingError, setBookingError] = useState('');
  const [bookingAttempt, setBookingAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(null); setPayments([]);
    void paymentsApi.list({ page, limit: 5, status, signal: controller.signal })
      .then((response) => { setPayments(response.payments); setPagination(response.pagination); })
      .catch((caught) => { if (!controller.signal.aborted) setError(caught); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [page, status]);

  useEffect(() => {
    const controller = new AbortController();
    setCurrencyLoading(true); setCurrencyError('');
    void paymentsApi.all(controller.signal)
      .then((records) => {
        const available = [...new Set(records.map((payment) => payment.currency.toUpperCase()).filter((value) => /^[A-Z]{3}$/.test(value)))];
        setCurrencies(available);
        setCurrency((current) => available.includes(current) ? current : available[0] || '');
      })
      .catch((caught) => { if (!controller.signal.aborted) { setCurrencies([]); setCurrency(''); setCurrencyError(messageForError(caught)); } })
      .finally(() => { if (!controller.signal.aborted) setCurrencyLoading(false); });
    return () => controller.abort();
  }, [currencyAttempt]);

  useEffect(() => {
    if (!currency) { setSummary(null); setFinancialTrend(null); setFinancialLoading(false); setFinancialError(''); return; }
    const controller = new AbortController();
    setFinancialLoading(true); setFinancialError(''); setSummary(null); setFinancialTrend(null);
    void Promise.all([
      paymentsApi.adminFinancialSummary(currency, days, controller.signal),
      paymentsApi.adminFinancialTrend(currency, days, controller.signal),
    ]).then(([nextSummary, nextTrend]) => { setSummary(nextSummary); setFinancialTrend(nextTrend); })
      .catch((caught) => { if (!controller.signal.aborted) setFinancialError(messageForError(caught)); })
      .finally(() => { if (!controller.signal.aborted) setFinancialLoading(false); });
    return () => controller.abort();
  }, [currency, days, financialAttempt]);

  useEffect(() => {
    const controller = new AbortController();
    setBookingLoading(true); setBookingError(''); setBookingTrend(null);
    void bookingsApi.adminTrend(days, controller.signal)
      .then(setBookingTrend)
      .catch((caught) => { if (!controller.signal.aborted) setBookingError(messageForError(caught)); })
      .finally(() => { if (!controller.signal.aborted) setBookingLoading(false); });
    return () => controller.abort();
  }, [bookingAttempt, days]);

  const setFilter = (value: string) => setSearch(value ? { status: value } : {});
  const goToPage = (nextPage: number) => {
    const next = new URLSearchParams(); if (status) next.set('status', status); next.set('page', String(nextPage)); setSearch(next);
  };

  return <main className="admin-page"><div className="admin-shell">
    <PageHeader eyebrow={t('admin.payments.eyebrow')} title={t('admin.payments.title')} actions={<div className="admin-payment-report-filters">
      <label>{t('admin.payments.currency')}<select value={currency} disabled={currencyLoading || !currencies.length} onChange={(event) => setCurrency(event.target.value)}>{currencies.length ? currencies.map((value) => <option key={value} value={value}>{value}</option>) : <option value="">{t('admin.payments.noCurrenciesOption')}</option>}</select></label>
      <label>{t('admin.payments.dateRange')}<select value={days} onChange={(event) => setDays(Number(event.target.value) as AdminReportDays)}>{REPORT_DAYS.map((value) => <option key={value} value={value}>{t('admin.payments.days', { count: value })}</option>)}</select></label>
    </div>} />
    <section className="admin-payment-insights" aria-label={t('admin.payments.insightsLabel')}>
      <article className="admin-panel admin-payment-breakdown">
        <header><div><p className="admin-kicker">{t('admin.payments.selectedPeriod')}</p><h2>{t('admin.payments.statusBreakdown')}</h2></div></header>
        <PageState loading={currencyLoading || (!!currency && financialLoading)} error={currencyError || financialError} empty={!currency || !summary} retry={() => currencyError ? setCurrencyAttempt((value) => value + 1) : setFinancialAttempt((value) => value + 1)} emptyCopy={t('admin.payments.noCurrencies')}>
          {summary && <><dl className="admin-payment-status-list">{PAYMENT_STATUSES.map((value) => <div key={value}><dt><StatusChip status={value} tone={PAYMENT_CHIP[value]} /></dt><dd>{summary.statusCounts[value]}</dd></div>)}</dl><div className="admin-payment-summary"><div><span>{t('admin.payments.succeededAmount')}</span><strong>{formatMinorCurrencyExact(summary.succeededAmountMinor, summary.currency)}</strong></div><div><span>{t('admin.payments.succeededPayments')}</span><strong>{summary.succeededCount}</strong></div></div></>}
        </PageState>
      </article>
      <div className="admin-payment-trends">
        <article className="admin-panel admin-chart-card">
          <header><div><h2>{t('admin.payments.succeededTrend')}</h2></div></header>
          <PageState loading={currencyLoading || (!!currency && financialLoading)} error={currencyError || financialError} empty={!currency || !financialTrend || financialTrend.trend.every((point) => point.succeededAmountMinor === '0')} retry={() => currencyError ? setCurrencyAttempt((value) => value + 1) : setFinancialAttempt((value) => value + 1)} emptyCopy={!currency ? t('admin.payments.noCurrencies') : t('admin.payments.noSucceeded')}>
            {financialTrend && <AdminLineChart label={t('admin.payments.succeededChartLabel', { currency: financialTrend.currency })} data={financialTrend.trend.map((point) => ({ date: point.date, value: point.succeededAmountMinor }))} formatValue={(value) => formatMinorCurrencyExact(value, financialTrend.currency)} />}
          </PageState>
        </article>
        <article className="admin-panel admin-chart-card admin-chart-card--compact">
          <header><div><h2>{t('admin.payments.bookingsTrend')}</h2></div></header>
          <PageState loading={bookingLoading} error={bookingError} empty={!bookingTrend || bookingTrend.trend.every((point) => point.count === 0)} retry={() => setBookingAttempt((value) => value + 1)} emptyCopy={t('admin.payments.noBookings')}>
            {bookingTrend && <AdminLineChart compact integerTicks label={t('admin.payments.bookingsChartLabel')} data={bookingTrend.trend.map((point) => ({ date: point.date, value: point.count }))} formatValue={(value) => value} />}
          </PageState>
        </article>
      </div>
    </section>
    <div className="admin-toolbar"><label>{t('admin.payments.statusFilter')}<select value={status || ''} onChange={(event) => setFilter(event.target.value)}><option value="">{t('admin.payments.allStatuses')}</option>{PAYMENT_STATUSES.map((value) => <option key={value} value={value}>{t(`admin.status.payment.${value}`)}</option>)}</select></label><span>{t('admin.payments.totalRecords', { total: pagination.total })}</span></div>

    <PageState loading={loading} error={error} empty={!payments.length}>
      <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>{t('admin.payments.columns.payment')}</th><th>{t('admin.payments.columns.bookingPayer')}</th><th>{t('admin.payments.columns.source')}</th><th>{t('admin.payments.columns.status')}</th><th>{t('admin.payments.columns.amount')}</th><th>{t('admin.payments.columns.createdPaid')}</th></tr></thead><tbody>{payments.map((payment) => <tr key={payment.id}><td><strong>{shortId(payment.id)}</strong><small>{payment.externalPaymentId ? shortId(payment.externalPaymentId) : t('admin.payments.noExternalReference')}</small></td><td><strong>{shortId(payment.bookingId)}</strong><small>{shortId(payment.payerId)}</small></td><td>{payment.processor === 'workshop_ai_mock' ? t('admin.payments.mockProcessor') : processorName(payment.processor)}</td><td><StatusChip status={payment.status} tone={PAYMENT_CHIP[payment.status]} /></td><td>{formatMinorCurrency(payment.amountMinor, payment.currency)}</td><td><strong>{formatDate(payment.createdAt)}</strong><small>{t('admin.payments.paidOn', { date: formatDate(payment.paidAt) })}</small></td></tr>)}</tbody></table></div>
      <Pager pagination={pagination} onPage={goToPage} />
    </PageState>
  </div></main>;
}

export function AdminAccountPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  if (!user) return null;
  return <main className="admin-page"><div className="admin-shell admin-shell--narrow">
    <PageHeader eyebrow={t('admin.workspace')} title={t('admin.account.title')} copy={t('admin.account.copy')} />
    <section className="admin-account-card"><div className="admin-account-identity"><span aria-hidden="true">{user.displayName.slice(0, 1).toUpperCase()}</span><div><h2>{user.displayName}</h2><p>{user.email}</p></div></div><dl className="admin-account-facts"><div><dt>{t('admin.account.phone')}</dt><dd>{user.phone || t('admin.account.notProvided')}</dd></div><div><dt>{t('admin.account.accountStatus')}</dt><dd><StatusChip status={user.accountStatus} /></dd></div><div><dt>{t('admin.account.roles')}</dt><dd>{user.roles.map((role) => t(`admin.status.role.${role}`)).join(', ')}</dd></div><div><dt>{t('admin.account.created')}</dt><dd>{formatDate(user.createdAt)}</dd></div></dl></section>
  </div></main>;
}
