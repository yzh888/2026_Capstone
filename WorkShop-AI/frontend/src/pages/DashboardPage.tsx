import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import type { UserRole } from '../types/api';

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
            <EmptyDashboardSection icon="calendar" title="No upcoming bookings to show" copy="Your next confirmed service will be easy to find here." />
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
            <EmptyDashboardSection icon="calendar" title="No upcoming jobs to show" copy="Confirmed bookings and their scheduled times will appear here." />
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

export function DashboardPage({ role }: { role: UserRole }) {
  const { user } = useAuth();
  const name = user?.displayName || 'there';
  const status = user?.accountStatus || 'active';

  if (role === 'customer') return <CustomerDashboard name={name} status={status} />;
  if (role === 'provider') return <ProviderDashboard name={name} status={status} />;

  return <main className="page"><section className="hero-card"><p className="eyebrow">Authenticated workspace</p><h1>Admin Dashboard</h1><p>Welcome, {name}.</p><Link className="button-link" to="/customer/account">View profile</Link></section></main>;
}
