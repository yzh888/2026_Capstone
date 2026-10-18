import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { providerApi } from '../api/provider';
import { paymentsApi } from '../api/payments';
import { useAuth } from '../auth/AuthContext';
import { formatLocale } from '../i18n';
import type { Credential, Pagination, Payment, PaymentStatus, ProviderProfile, Service, ServiceStatus } from '../types/api';
import { formatMinorCurrency } from '../utils/currency';
import { userMessageText, type UserMessage } from '../utils/errors';

const EMPTY_PAGE: Pagination = { page: 1, limit: 20, total: 0, totalPages: 1 };

type StatusGroup = 'verification' | 'service' | 'payment' | 'account' | 'role';

function pageFrom(value: string | null) {
  const page = Number(value);
  return Number.isInteger(page) && page > 0 ? page : 1;
}

function readable(value: string) {
  return value.replace(/_/g, ' ');
}

function useStatusLabel() {
  const { t } = useTranslation();
  return (group: StatusGroup, value: string) => t(`admin.status.${group}.${value}` as never, { defaultValue: readable(value) }) as string;
}

function formatDate(value: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? '—' : new Intl.DateTimeFormat(formatLocale(), { dateStyle: 'medium' }).format(date);
}

function formatRating(value: number) {
  return new Intl.NumberFormat(formatLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value);
}

function shortId(value: string) {
  return value.length > 12 ? `${value.slice(0, 8)}…` : value;
}

function PageHeader({ eyebrow, title, copy }: { eyebrow: string; title: string; copy: string }) {
  return <header className="admin-page-header"><div><p className="admin-kicker">{eyebrow}</p><h1>{title}</h1><p>{copy}</p></div></header>;
}

function PageState({ loading, error, empty, children }: { loading: boolean; error: UserMessage | null; empty: boolean; children: React.ReactNode }) {
  const { t } = useTranslation();
  if (loading) return <div className="admin-state" role="status">{t('admin.state.loading')}</div>;
  if (error) return <div className="admin-state admin-state--error" role="alert">{userMessageText(error)}</div>;
  if (empty) return <div className="admin-state">{t('admin.state.empty')}</div>;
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

function StatusChip({ group, status, tone = status }: { group: StatusGroup; status: string; tone?: string }) {
  const label = useStatusLabel();
  return <span className={`status-chip ${tone}`}>{label(group, status)}</span>;
}

export function AdminProvidersPage() {
  const { t } = useTranslation();
  const [search, setSearch] = useSearchParams();
  const page = pageFrom(search.get('page'));
  const status = search.get('status') || '';
  const [providers, setProviders] = useState<ProviderProfile[]>([]);
  const [pagination, setPagination] = useState(EMPTY_PAGE);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<UserMessage | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(null);
    void providerApi.listProfiles({ page, limit: 20, verificationStatus: status || undefined, signal: controller.signal })
      .then((response) => { setProviders(response.providers); setPagination(response.pagination); })
      .catch((caught) => { if (!controller.signal.aborted) setError({ error: caught }); })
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
    <PageHeader eyebrow={t('admin.workspace')} title={t('admin.providers.title')} copy={t('admin.providers.copy')} />
    <div className="admin-toolbar"><label>{t('admin.providers.verificationStatus')}<select value={status} onChange={(event) => update(event.target.value)}><option value="">{t('admin.providers.allVisible')}</option><option value="unverified">{t('admin.providers.filter.unverified')}</option><option value="pending">{t('admin.providers.filter.pending')}</option><option value="verified">{t('admin.providers.filter.verified')}</option></select></label><span>{t('admin.providers.visibleRecords', { total: pagination.total })}</span></div>
    <PageState loading={loading} error={error} empty={!providers.length}>
      <div className="admin-record-list">
        {providers.map((provider) => <article className="admin-record-card" key={provider.id}>
          <div className="admin-record-main"><div><h2>{provider.businessName}</h2><p>{provider.profileDescription || t('admin.providers.noDescription')}</p></div><StatusChip group="verification" status={provider.verificationStatus} /></div>
          <dl className="admin-facts"><div><dt>{t('admin.providers.rating')}</dt><dd>{provider.ratingCount ? t('admin.providers.ratingValue', { average: provider.ratingAverage == null ? '—' : formatRating(provider.ratingAverage), ratings: provider.ratingCount }) : t('admin.providers.noRatings')}</dd></div><div><dt>{t('admin.providers.experience')}</dt><dd>{t('admin.providers.experienceYears', { years: provider.experienceYears })}</dd></div><div><dt>{t('admin.providers.joined')}</dt><dd>{formatDate(provider.createdAt)}</dd></div></dl>
          {expanded === provider.id && <div className="admin-inline-details"><p><strong>{t('admin.providers.providerId')}</strong> {provider.id}</p><p><strong>{t('admin.providers.userId')}</strong> {provider.userId}</p><Link to={`/providers/${provider.id}`}>{t('admin.providers.openPublicProfile')}</Link></div>}
          <footer className="admin-row-actions"><button type="button" className="admin-secondary-action" aria-expanded={expanded === provider.id} onClick={() => setExpanded(expanded === provider.id ? null : provider.id)}>{expanded === provider.id ? t('admin.providers.hideDetails') : t('admin.providers.details')}</button><Link className="admin-primary-action" to={`/admin/credentials?providerId=${encodeURIComponent(provider.id)}`}>{t('admin.providers.credentials')}</Link></footer>
        </article>)}
      </div>
      <Pager pagination={pagination} onPage={goToPage} />
    </PageState>
  </div></main>;
}

const SERVICE_STATUSES: ServiceStatus[] = ['active', 'draft', 'inactive', 'archived'];

export function AdminServicesPage() {
  const { t } = useTranslation();
  const label = useStatusLabel();
  const [search, setSearch] = useSearchParams();
  const page = pageFrom(search.get('page'));
  const rawStatus = search.get('status');
  const status: ServiceStatus = SERVICE_STATUSES.includes(rawStatus as ServiceStatus) ? rawStatus as ServiceStatus : 'active';
  const [services, setServices] = useState<Service[]>([]);
  const [pagination, setPagination] = useState(EMPTY_PAGE);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<UserMessage | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(null);
    void providerApi.listAdminServices({ page, limit: 20, status, signal: controller.signal })
      .then((response) => { setServices(response.services); setPagination(response.pagination); })
      .catch((caught) => { if (!controller.signal.aborted) setError({ error: caught }); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [page, status]);

  const setFilter = (nextStatus: ServiceStatus) => setSearch({ status: nextStatus });
  const goToPage = (nextPage: number) => setSearch({ status, page: String(nextPage) });

  return <main className="admin-page"><div className="admin-shell">
    <PageHeader eyebrow={t('admin.workspace')} title={t('admin.services.title')} copy={t('admin.services.copy')} />
    <div className="admin-filter-tabs" role="group" aria-label={t('admin.services.statusGroup')}>{SERVICE_STATUSES.map((value) => <button type="button" key={value} className={status === value ? 'active' : ''} onClick={() => setFilter(value)}>{label('service', value)}</button>)}</div>
    <div className="admin-toolbar admin-toolbar--summary"><span>{t('admin.services.summary', { total: pagination.total, status: label('service', status) })}</span></div>
    <PageState loading={loading} error={error} empty={!services.length}>
      <div className="admin-record-list">{services.map((service) => <article className="admin-record-card" key={service.id}>
        <div className="admin-record-main"><div><h2>{service.title}</h2><p>{service.description}</p></div><StatusChip group="service" status={service.status} /></div>
        <dl className="admin-facts"><div><dt>{t('admin.services.price')}</dt><dd>{formatMinorCurrency(service.priceMinor, service.currency)}</dd></div><div><dt>{t('admin.services.provider')}</dt><dd><Link to={`/providers/${service.providerId}`}>{shortId(service.providerId)}</Link></dd></div><div><dt>{t('admin.services.category')}</dt><dd>{shortId(service.categoryId)}</dd></div></dl>
        {!!service.skills.length && <ul className="admin-tags">{service.skills.map((skill) => <li key={skill}>{skill}</li>)}</ul>}
      </article>)}</div>
      <Pager pagination={pagination} onPage={goToPage} />
    </PageState>
  </div></main>;
}

export function AdminCredentialsPage() {
  const { t } = useTranslation();
  // Known credential type codes have labels; other codes keep their readable code.
  const credentialType = (code: string) => t(`admin.credentialTypes.${code}` as never, { defaultValue: readable(code) }) as string;
  const [search, setSearch] = useSearchParams();
  const providerId = search.get('providerId') || '';
  const page = pageFrom(search.get('page'));
  const [providers, setProviders] = useState<ProviderProfile[]>([]);
  const [credentials, setCredentials] = useState<Credential[]>([]);
  const [pagination, setPagination] = useState(EMPTY_PAGE);
  const [providerLoading, setProviderLoading] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<UserMessage | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void providerApi.listProfiles({ page: 1, limit: 100, signal: controller.signal })
      .then((response) => setProviders(response.providers))
      .catch((caught) => { if (!controller.signal.aborted) setError({ error: caught }); })
      .finally(() => { if (!controller.signal.aborted) setProviderLoading(false); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!providerId) { setCredentials([]); setPagination(EMPTY_PAGE); setLoading(false); return; }
    const controller = new AbortController();
    setLoading(true); setError(null);
    void providerApi.listCredentialsPage(providerId, { page, limit: 20, signal: controller.signal })
      .then((response) => { setCredentials(response.credentials); setPagination(response.pagination); })
      .catch((caught) => { if (!controller.signal.aborted) setError({ error: caught }); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [providerId, page]);

  const selectedProvider = providers.find((provider) => provider.id === providerId);
  const selectProvider = (id: string) => setSearch(id ? { providerId: id } : {});
  const goToPage = (nextPage: number) => setSearch({ providerId, page: String(nextPage) });

  return <main className="admin-page"><div className="admin-shell">
    <PageHeader eyebrow={t('admin.workspace')} title={t('admin.credentials.title')} copy={t('admin.credentials.copy')} />
    <div className="admin-toolbar"><label>{t('admin.credentials.provider')}<select value={providerId} disabled={providerLoading} onChange={(event) => selectProvider(event.target.value)}><option value="">{t('admin.credentials.selectProvider')}</option>{providerId && !selectedProvider && <option value={providerId}>{t('admin.credentials.selectedProvider', { id: shortId(providerId) })}</option>}{providers.map((provider) => <option key={provider.id} value={provider.id}>{provider.businessName}</option>)}</select></label>{providerId && <span>{t('admin.credentials.recordsFor', { total: pagination.total, name: selectedProvider?.businessName || shortId(providerId) })}</span>}</div>
    {!providerId ? <div className={`admin-state ${error ? 'admin-state--error' : ''}`}>{error ? userMessageText(error) : t('admin.credentials.choosePrompt')}</div> : <PageState loading={loading} error={error} empty={!credentials.length}>
      <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>{t('admin.credentials.columns.credential')}</th><th>{t('admin.credentials.columns.issuer')}</th><th>{t('admin.credentials.columns.status')}</th><th>{t('admin.credentials.columns.issued')}</th><th>{t('admin.credentials.columns.expires')}</th><th>{t('admin.credentials.columns.visibility')}</th></tr></thead><tbody>{credentials.map((credential) => <tr key={credential.id}><td><strong>{credential.credentialName || credentialType(credential.credentialTypeCode)}</strong><small>{credentialType(credential.credentialTypeCode)}</small></td><td>{credential.issuer || '—'}</td><td><StatusChip group="verification" status={credential.verificationStatus} /></td><td>{formatDate(credential.issueDate)}</td><td>{formatDate(credential.expiryDate)}</td><td>{credential.isPublic ? t('admin.credentials.public') : t('admin.credentials.private')}</td></tr>)}</tbody></table></div>
      <Pager pagination={pagination} onPage={goToPage} />
    </PageState>}
    <p className="admin-limit-note">{t('admin.credentials.limitNote')}</p>
  </div></main>;
}

const PAYMENT_STATUSES: PaymentStatus[] = ['pending', 'authorized', 'succeeded', 'failed', 'refunded', 'cancelled'];
const PAYMENT_CHIP: Record<PaymentStatus, string> = { pending: 'pending', authorized: 'confirmed', succeeded: 'completed', failed: 'rejected', refunded: 'inactive', cancelled: 'cancelled' };

export function AdminPaymentsPage() {
  const { t } = useTranslation();
  const label = useStatusLabel();
  const [search, setSearch] = useSearchParams();
  const page = pageFrom(search.get('page'));
  const rawStatus = search.get('status');
  const status = PAYMENT_STATUSES.includes(rawStatus as PaymentStatus) ? rawStatus as PaymentStatus : undefined;
  const [payments, setPayments] = useState<Payment[]>([]);
  const [pagination, setPagination] = useState(EMPTY_PAGE);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<UserMessage | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(null); setPayments([]);
    void paymentsApi.list({ page, limit: 20, status, signal: controller.signal })
      .then((response) => { setPayments(response.payments); setPagination(response.pagination); })
      .catch((caught) => { if (!controller.signal.aborted) setError({ error: caught }); })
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
  const processorName = (processor: string) => {
    if (processor === 'stripe') return 'Stripe';
    if (processor === 'workshop_ai_mock') return t('admin.payments.mockProcessor');
    return readable(processor);
  };

  return <main className="admin-page"><div className="admin-shell">
    <PageHeader eyebrow={t('admin.payments.eyebrow')} title={t('admin.payments.title')} copy={t('admin.payments.copy')} />
    <div className="admin-toolbar"><label>{t('admin.payments.statusFilter')}<select value={status || ''} onChange={(event) => setFilter(event.target.value)}><option value="">{t('admin.payments.allStatuses')}</option>{PAYMENT_STATUSES.map((value) => <option key={value} value={value}>{label('payment', value)}</option>)}</select></label><span>{t('admin.payments.totalRecords', { total: pagination.total })}</span></div>
    {!!Object.keys(totals).length && <section className="admin-amount-summary" aria-label={t('admin.payments.summaryLabel')}><div><p>{t('admin.payments.currentPage')}</p><strong>{t('admin.payments.recordsShown', { shown: payments.length })}</strong></div>{Object.entries(totals).map(([currency, amount]) => <div key={currency}><p>{t('admin.payments.listedSucceeded', { currency })}</p><strong>{formatMinorCurrency(amount.listed, currency)} / {formatMinorCurrency(amount.succeeded, currency)}</strong></div>)}</section>}
    <PageState loading={loading} error={error} empty={!payments.length}>
      <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>{t('admin.payments.columns.payment')}</th><th>{t('admin.payments.columns.bookingPayer')}</th><th>{t('admin.payments.columns.source')}</th><th>{t('admin.payments.columns.status')}</th><th>{t('admin.payments.columns.amount')}</th><th>{t('admin.payments.columns.createdPaid')}</th></tr></thead><tbody>{payments.map((payment) => <tr key={payment.id}><td><strong>{shortId(payment.id)}</strong><small>{payment.externalPaymentId ? shortId(payment.externalPaymentId) : t('admin.payments.noExternalReference')}</small></td><td><strong>{shortId(payment.bookingId)}</strong><small>{shortId(payment.payerId)}</small></td><td>{processorName(payment.processor)}</td><td><StatusChip group="payment" status={payment.status} tone={PAYMENT_CHIP[payment.status]} /></td><td>{formatMinorCurrency(payment.amountMinor, payment.currency)}</td><td><strong>{formatDate(payment.createdAt)}</strong><small>{t('admin.payments.paidOn', { date: formatDate(payment.paidAt) })}</small></td></tr>)}</tbody></table></div>
      <Pager pagination={pagination} onPage={goToPage} />
    </PageState>
    <p className="admin-limit-note">{t('admin.payments.limitNote')}</p>
  </div></main>;
}

export function AdminAccountPage() {
  const { user } = useAuth();
  const { t } = useTranslation();
  const label = useStatusLabel();
  if (!user) return null;
  return <main className="admin-page"><div className="admin-shell admin-shell--narrow">
    <PageHeader eyebrow={t('admin.workspace')} title={t('admin.account.title')} copy={t('admin.account.copy')} />
    <section className="admin-account-card"><div className="admin-account-identity"><span aria-hidden="true">{user.displayName.slice(0, 1).toUpperCase()}</span><div><h2>{user.displayName}</h2><p>{user.email}</p></div></div><dl className="admin-account-facts"><div><dt>{t('admin.account.phone')}</dt><dd>{user.phone || t('admin.account.notProvided')}</dd></div><div><dt>{t('admin.account.accountStatus')}</dt><dd><StatusChip group="account" status={user.accountStatus} /></dd></div><div><dt>{t('admin.account.roles')}</dt><dd>{user.roles.map((role) => label('role', role)).join(', ')}</dd></div><div><dt>{t('admin.account.created')}</dt><dd>{formatDate(user.createdAt)}</dd></div></dl></section>
  </div></main>;
}
