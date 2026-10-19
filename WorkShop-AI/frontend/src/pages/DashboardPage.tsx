import { UpcomingBookings } from '../components/bookings/BookingShared';
import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { providerApi } from '../api/provider';
import { paymentsApi } from '../api/payments';
import { useAuth } from '../auth/AuthContext';
import type { Payment, UserRole } from '../types/api';
import { formatMinorCurrency } from '../utils/currency';
import { messageForError } from '../utils/errors';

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
  return <aside className="dashboard-side-card">
    <p className="dashboard-label">Your account</p>
    <div className="dashboard-account-status"><span aria-hidden="true">✓</span><div><strong>Account ready</strong><p>Status: {status.replace(/_/g, ' ')}</p></div></div>
    <Link className="dashboard-text-link" to="/customer/account">View account <ArrowIcon /></Link>
  </aside>;
}

function CustomerDashboard({ name, status }: { name: string; status: string }) {
  return <main className="dashboard-page customer-dashboard">
    <div className="dashboard-shell">
      <section className="dashboard-hero">
        <div className="dashboard-hero-copy">
          <p className="dashboard-label">Customer workspace</p>
          <h1>Welcome back, {name}</h1>
          <p>Find trusted local help and keep your service journey moving.</p>
        </div>
        <Link className="dashboard-search-preview search-dashboard-entry" to="/customer/search" aria-label="Open service search">
          <SearchIcon /><div><strong>What service do you need today?</strong><span>Search by service or describe the job in your own words.</span></div>
          <span className="search-dashboard-entry-action">Explore <ArrowIcon /></span>
        </Link>
      </section>

      <div className="dashboard-layout">
        <div className="dashboard-main-column">
          <section className="dashboard-section">
            <div className="dashboard-section-heading"><div><p className="dashboard-label">Next actions</p><h2>Start with what you need</h2></div></div>
            <div className="dashboard-journey" aria-label="Customer service journey">
              <div><span>01</span><strong>Find a service</strong><p>Explore providers for your local service needs.</p></div>
              <div><span>02</span><strong>Request and compare</strong><p>Review quotes before choosing a provider.</p></div>
              <div><span>03</span><strong>Book and manage</strong><p>Keep confirmed work and follow-up in one place.</p></div>
            </div>
          </section>
          <section className="dashboard-section dashboard-activity-section">
            <div className="dashboard-section-heading"><div><p className="dashboard-label">Current activity</p><h2>Your service activity</h2></div></div>
            <EmptyDashboardSection icon="search" title="No service activity to show" copy="Requests and quotes will appear here once those features are connected to this dashboard." />
          </section>
          <section className="dashboard-section dashboard-booking-section">
            <div className="dashboard-section-heading"><div><p className="dashboard-label">Schedule</p><h2>Upcoming bookings</h2></div></div>
            <UpcomingBookings role="customer" />
          </section>
        </div>
        <div className="dashboard-side-column">
          <AccountCard status={status} />
          <aside className="dashboard-note">
            <span aria-hidden="true">✦</span><div><strong>A calmer way to arrange local services</strong><p>Your dashboard will focus on the next useful step, not unnecessary statistics.</p></div>
          </aside>
        </div>
      </div>
    </div>
  </main>;
}

function ProviderDashboard({ name, status }: { name: string; status: string }) {
  return <main className="dashboard-page provider-dashboard">
    <div className="dashboard-shell">
      <section className="dashboard-hero provider-dashboard-hero">
        <div className="dashboard-hero-copy">
          <p className="dashboard-label">Provider workspace</p>
          <h1>Welcome back, {name}</h1>
          <p>Stay ready for new opportunities and keep upcoming work organised.</p>
          <Link className="dashboard-primary-link" to="/customer/account">Review your profile <ArrowIcon /></Link>
        </div>
        <div className="dashboard-hero-mark" aria-hidden="true"><span /><span /><span /></div>
      </section>

      <div className="dashboard-layout">
        <div className="dashboard-main-column">
          <section className="dashboard-section">
            <div className="dashboard-section-heading"><div><p className="dashboard-label">Discover work</p><h2>New opportunities</h2></div></div>
            <EmptyDashboardSection icon="search" title="No opportunities to show" copy="Matching service requests will appear here when this dashboard is connected to request data." />
          </section>
          <section className="dashboard-section dashboard-booking-section">
            <div className="dashboard-section-heading"><div><p className="dashboard-label">Schedule</p><h2>Upcoming work</h2></div></div>
            <UpcomingBookings role="provider" />
          </section>
        </div>
        <div className="dashboard-side-column">
          <aside className="dashboard-side-card provider-readiness">
            <p className="dashboard-label">Provider setup</p><h2>Be ready for your next customer</h2>
            <ul>
              <li className="complete"><span>✓</span><div><strong>Account information</strong><small>Available</small></div></li>
              <li><span>○</span><div><strong>Services</strong><small>Not connected here</small></div></li>
              <li><span>○</span><div><strong>Availability</strong><small>Not connected here</small></div></li>
              <li><span>○</span><div><strong>Verification</strong><small>Not connected here</small></div></li>
            </ul>
            <Link className="dashboard-text-link" to="/customer/account">Review profile <ArrowIcon /></Link>
          </aside>
          <AccountCard status={status} />
        </div>
      </div>
    </div>
  </main>;
}

function AdminDashboard({ name }: { name: string }) {
  const [stats, setStats] = useState({ providers: 0, services: 0, payments: 0 });
  const [recentPayments, setRecentPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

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
      if (!controller.signal.aborted) setError(messageForError(caught));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, []);

  return <main className="admin-page"><div className="admin-shell">
    <section className="admin-dashboard-hero"><div><p className="admin-kicker">Admin workspace</p><h1>Welcome back, {name}</h1><p>Monitor the platform records available through the current administration APIs.</p></div><Link className="admin-secondary-action" to="/admin/account">My account</Link></section>
    {error && <div className="admin-state admin-state--error" role="alert">{error}</div>}
    <section className="admin-stat-grid" aria-label="Platform overview">
      <Link to="/admin/providers"><span>Visible Providers</span><strong>{loading ? '…' : stats.providers}</strong><small>Profiles visible through the provider API</small></Link>
      <Link to="/admin/services?status=active"><span>Active Services</span><strong>{loading ? '…' : stats.services}</strong><small>Active service listings</small></Link>
      <Link to="/admin/payments"><span>Payment Records</span><strong>{loading ? '…' : stats.payments}</strong><small>Platform payment rows</small></Link>
    </section>
    <section className="admin-dashboard-grid"><article className="admin-panel"><header><div><p className="admin-kicker">Latest activity</p><h2>Recent Payments</h2></div><Link to="/admin/payments">View all</Link></header>
      {loading ? <div className="admin-state" role="status">Loading current records…</div> : recentPayments.length ? <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Payment</th><th>Status</th><th>Amount</th><th>Created</th></tr></thead><tbody>{recentPayments.map((payment) => <tr key={payment.id}><td>{payment.id.length > 12 ? `${payment.id.slice(0, 8)}…` : payment.id}</td><td><span className={`status-chip ${payment.status === 'succeeded' ? 'completed' : payment.status === 'failed' ? 'rejected' : payment.status}`}>{payment.status}</span></td><td>{formatMinorCurrency(payment.amountMinor, payment.currency)}</td><td>{new Intl.DateTimeFormat('en-AU', { dateStyle: 'medium' }).format(new Date(payment.createdAt))}</td></tr>)}</tbody></table></div> : <div className="admin-state">No payment records are available.</div>}
    </article><aside className="admin-panel admin-shortcuts"><p className="admin-kicker">Direct access</p><h2>Browse Records</h2><Link to="/admin/providers">Service providers <ArrowIcon /></Link><Link to="/admin/services">Service listings <ArrowIcon /></Link><Link to="/admin/credentials">Provider credentials <ArrowIcon /></Link><Link to="/admin/payments">Payment records <ArrowIcon /></Link></aside></section>
  </div></main>;
}

export function DashboardPage({ role }: { role: UserRole }) {
  const { user } = useAuth();
  const name = user?.displayName || 'there';
  const status = user?.accountStatus || 'active';

  if (role === 'customer') return <CustomerDashboard name={name} status={status} />;
  if (role === 'provider') return <ProviderDashboard name={name} status={status} />;

  return <AdminDashboard name={name} />;
}
