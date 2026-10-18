import { UpcomingBookings } from '../components/bookings/BookingShared';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useEffect, useState } from 'react';
import { providerApi } from '../api/provider';
import { paymentsApi } from '../api/payments';
import { useAuth } from '../auth/AuthContext';
import type { Payment, UserRole } from '../types/api';
import { formatMinorCurrency } from '../utils/currency';
import { formatLocale } from '../i18n';
import { userMessageText, type UserMessage } from '../utils/errors';

function ArrowIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M14 7l5 5-5 5" /></svg>;
}

function SearchIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6" /><path d="m16 16 4 4" /></svg>;
}

function CalendarIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4m10-4v4M3 10h18" /></svg>;
}

function EmptyDashboardSection({ title, copy, icon }: { title: string; copy: string; icon: 'search' | 'calendar' }) {
  return <div className="dashboard-empty">
    <span className="dashboard-empty-icon">{icon === 'search' ? <SearchIcon /> : <CalendarIcon />}</span>
    <div><h3>{title}</h3><p>{copy}</p></div>
  </div>;
}

function AccountCard({ status }: { status: string }) {
  const { t } = useTranslation();
  return <aside className="dashboard-side-card">
    <p className="dashboard-label">{t('dashboard.yourAccount')}</p>
    <div className="dashboard-account-status"><span aria-hidden="true">✓</span><div><strong>{t('dashboard.accountReady')}</strong><p>{t('dashboard.status', { status: status.replace(/_/g, ' ') })}</p></div></div>
    <Link className="dashboard-text-link" to="/customer/account">{t('dashboard.viewAccount')} <ArrowIcon /></Link>
  </aside>;
}

function CustomerDashboard({ name, status }: { name: string; status: string }) {
  const { t } = useTranslation();
  return <main className="dashboard-page customer-dashboard">
    <div className="dashboard-shell">
      <section className="dashboard-hero">
        <div className="dashboard-hero-copy">
          <p className="dashboard-label">{t('dashboard.customerWorkspace')}</p>
          <h1>{t('dashboard.welcomeBack', { name })}</h1>
          <p>{t('dashboard.customerIntro')}</p>
        </div>
        <Link className="dashboard-search-preview search-dashboard-entry" to="/customer/search" aria-label={t('dashboard.openSearch')}>
          <SearchIcon /><div><strong>{t('dashboard.searchPrompt')}</strong><span>{t('dashboard.searchHint')}</span></div>
          <span className="search-dashboard-entry-action">{t('dashboard.explore')} <ArrowIcon /></span>
        </Link>
      </section>

      <div className="dashboard-layout">
        <div className="dashboard-main-column">
          <section className="dashboard-section">
            <div className="dashboard-section-heading"><div><p className="dashboard-label">{t('dashboard.nextActions')}</p><h2>{t('dashboard.startWithNeed')}</h2></div></div>
            <div className="dashboard-journey" aria-label={t('dashboard.journey')}>
              <div><span>01</span><strong>{t('dashboard.findService')}</strong><p>{t('dashboard.findServiceCopy')}</p></div>
              <div><span>02</span><strong>{t('dashboard.requestCompare')}</strong><p>{t('dashboard.requestCompareCopy')}</p></div>
              <div><span>03</span><strong>{t('dashboard.bookManage')}</strong><p>{t('dashboard.bookManageCopy')}</p></div>
            </div>
          </section>
          <section className="dashboard-section dashboard-activity-section">
            <div className="dashboard-section-heading"><div><p className="dashboard-label">{t('dashboard.currentActivity')}</p><h2>{t('dashboard.serviceActivity')}</h2></div></div>
            <EmptyDashboardSection icon="search" title={t('dashboard.noActivityTitle')} copy={t('dashboard.noActivityCopy')} />
          </section>
          <section className="dashboard-section dashboard-booking-section">
            <div className="dashboard-section-heading"><div><p className="dashboard-label">{t('dashboard.schedule')}</p><h2>{t('dashboard.upcomingBookings')}</h2></div></div>
            <UpcomingBookings role="customer" />
          </section>
        </div>
        <div className="dashboard-side-column">
          <AccountCard status={status} />
          <aside className="dashboard-note">
            <span aria-hidden="true">✦</span><div><strong>{t('dashboard.calmerTitle')}</strong><p>{t('dashboard.calmerCopy')}</p></div>
          </aside>
        </div>
      </div>
    </div>
  </main>;
}

function ProviderDashboard({ name, status }: { name: string; status: string }) {
  const { t } = useTranslation();
  return <main className="dashboard-page provider-dashboard">
    <div className="dashboard-shell">
      <section className="dashboard-hero provider-dashboard-hero">
        <div className="dashboard-hero-copy">
          <p className="dashboard-label">{t('dashboard.providerWorkspace')}</p>
          <h1>{t('dashboard.welcomeBack', { name })}</h1>
          <p>{t('dashboard.providerIntro')}</p>
          <Link className="dashboard-primary-link" to="/customer/account">{t('dashboard.reviewYourProfile')} <ArrowIcon /></Link>
        </div>
        <div className="dashboard-hero-mark" aria-hidden="true"><span /><span /><span /></div>
      </section>

      <div className="dashboard-layout">
        <div className="dashboard-main-column">
          <section className="dashboard-section">
            <div className="dashboard-section-heading"><div><p className="dashboard-label">{t('dashboard.discoverWork')}</p><h2>{t('dashboard.newOpportunities')}</h2></div></div>
            <EmptyDashboardSection icon="search" title={t('dashboard.noOpportunitiesTitle')} copy={t('dashboard.noOpportunitiesCopy')} />
          </section>
          <section className="dashboard-section dashboard-booking-section">
            <div className="dashboard-section-heading"><div><p className="dashboard-label">{t('dashboard.schedule')}</p><h2>{t('dashboard.upcomingWork')}</h2></div></div>
            <UpcomingBookings role="provider" />
          </section>
        </div>
        <div className="dashboard-side-column">
          <aside className="dashboard-side-card provider-readiness">
            <p className="dashboard-label">{t('dashboard.providerSetup')}</p><h2>{t('dashboard.beReady')}</h2>
            <ul>
              <li className="complete"><span>✓</span><div><strong>{t('dashboard.accountInformation')}</strong><small>{t('dashboard.available')}</small></div></li>
              <li><span>○</span><div><strong>{t('dashboard.services')}</strong><small>{t('dashboard.notConnected')}</small></div></li>
              <li><span>○</span><div><strong>{t('dashboard.availability')}</strong><small>{t('dashboard.notConnected')}</small></div></li>
              <li><span>○</span><div><strong>{t('dashboard.verification')}</strong><small>{t('dashboard.notConnected')}</small></div></li>
            </ul>
            <Link className="dashboard-text-link" to="/customer/account">{t('dashboard.reviewProfile')} <ArrowIcon /></Link>
          </aside>
          <AccountCard status={status} />
        </div>
      </div>
    </div>
  </main>;
}

function AdminDashboard({ name }: { name: string }) {
  const { t } = useTranslation();
  const [stats, setStats] = useState({ providers: 0, services: 0, payments: 0 });
  const [recentPayments, setRecentPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<UserMessage | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      providerApi.listProfiles({ page: 1, limit: 1, signal: controller.signal }),
      providerApi.listAdminServices({ page: 1, limit: 1, status: 'active', signal: controller.signal }),
      paymentsApi.list({ page: 1, limit: 5, signal: controller.signal }),
    ]).then(([providerResult, serviceResult, paymentResult]) => {
      setStats({ providers: providerResult.pagination.total, services: serviceResult.pagination.total, payments: paymentResult.pagination.total });
      setRecentPayments(paymentResult.payments);
    }).catch((caught) => {
      if (!controller.signal.aborted) setError({ error: caught });
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, []);

  const paymentStatus = (status: string) => t(`admin.status.payment.${status}` as never, { defaultValue: status }) as string;

  return <main className="admin-page"><div className="admin-shell">
    <section className="admin-dashboard-hero"><div><p className="admin-kicker">{t('admin.workspace')}</p><h1>{t('admin.dashboard.welcome', { name })}</h1><p>{t('admin.dashboard.intro')}</p></div><Link className="admin-secondary-action" to="/admin/account">{t('admin.dashboard.myAccount')}</Link></section>
    {error && <div className="admin-state admin-state--error" role="alert">{userMessageText(error)}</div>}
    <section className="admin-stat-grid" aria-label={t('admin.dashboard.overview')}>
      <Link to="/admin/providers"><span>{t('admin.dashboard.visibleProviders')}</span><strong>{loading ? '…' : stats.providers}</strong><small>{t('admin.dashboard.visibleProvidersHint')}</small></Link>
      <Link to="/admin/services?status=active"><span>{t('admin.dashboard.activeServices')}</span><strong>{loading ? '…' : stats.services}</strong><small>{t('admin.dashboard.activeServicesHint')}</small></Link>
      <Link to="/admin/payments"><span>{t('admin.dashboard.paymentRecords')}</span><strong>{loading ? '…' : stats.payments}</strong><small>{t('admin.dashboard.paymentRecordsHint')}</small></Link>
    </section>
    <section className="admin-dashboard-grid"><article className="admin-panel"><header><div><p className="admin-kicker">{t('admin.dashboard.latestActivity')}</p><h2>{t('admin.dashboard.recentPayments')}</h2></div><Link to="/admin/payments">{t('admin.dashboard.viewAll')}</Link></header>
      {loading ? <div className="admin-state" role="status">{t('admin.state.loading')}</div> : recentPayments.length ? <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>{t('admin.dashboard.columns.payment')}</th><th>{t('admin.dashboard.columns.status')}</th><th>{t('admin.dashboard.columns.amount')}</th><th>{t('admin.dashboard.columns.created')}</th></tr></thead><tbody>{recentPayments.map((payment) => <tr key={payment.id}><td>{payment.id.length > 12 ? `${payment.id.slice(0, 8)}…` : payment.id}</td><td><span className={`status-chip ${payment.status === 'succeeded' ? 'completed' : payment.status === 'failed' ? 'rejected' : payment.status}`}>{paymentStatus(payment.status)}</span></td><td>{formatMinorCurrency(payment.amountMinor, payment.currency)}</td><td>{new Intl.DateTimeFormat(formatLocale(), { dateStyle: 'medium' }).format(new Date(payment.createdAt))}</td></tr>)}</tbody></table></div> : <div className="admin-state">{t('admin.dashboard.noPayments')}</div>}
    </article><aside className="admin-panel admin-shortcuts"><p className="admin-kicker">{t('admin.dashboard.directAccess')}</p><h2>{t('admin.dashboard.browseRecords')}</h2><Link to="/admin/providers">{t('admin.dashboard.shortcuts.providers')} <ArrowIcon /></Link><Link to="/admin/services">{t('admin.dashboard.shortcuts.services')} <ArrowIcon /></Link><Link to="/admin/credentials">{t('admin.dashboard.shortcuts.credentials')} <ArrowIcon /></Link><Link to="/admin/payments">{t('admin.dashboard.shortcuts.payments')} <ArrowIcon /></Link></aside></section>
  </div></main>;
}

export function DashboardPage({ role }: { role: UserRole }) {
  const { user } = useAuth();
  const { t } = useTranslation();
  const name = user?.displayName || t('dashboard.there');
  const status = user?.accountStatus || 'active';

  if (role === 'customer') return <CustomerDashboard name={name} status={status} />;
  if (role === 'provider') return <ProviderDashboard name={name} status={status} />;

  return <AdminDashboard name={name} />;
}
