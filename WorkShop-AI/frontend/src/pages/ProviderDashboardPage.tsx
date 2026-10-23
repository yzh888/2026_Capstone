import { ProviderGettingStarted } from '../components/onboarding/GettingStarted';
import { UpcomingBookings } from '../components/bookings/BookingShared';
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { providerApi } from "../api/provider";
import { useAuth } from "../auth/AuthContext";
import type { Availability, ProviderProfile, Service } from "../types/api";
import { messageForError } from "../utils/errors";
import { availabilityTimezone } from "../utils/timezone";

export function ProviderDashboardPage() {
  const { user } = useAuth();
  return user ? <ProviderDashboard key={user.id} /> : null;
}
function ProviderDashboard() {
  const { user } = useAuth();
  const [provider, setProvider] = useState<ProviderProfile | null>(null);
  const [activeTotal, setActiveTotal] = useState<number | null>(null);
  const [services, setServices] = useState<Service[]>([]);
  const [availability, setAvailability] = useState<Availability[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    providerApi
      .getCurrent()
      .then(async ({ provider: p }) => {
        if (!active || p.userId !== user?.id) return;
        setProvider(p);
        const [serviceResult, availabilityResult] = await Promise.all([
          providerApi.listServices(p.id),
          providerApi.listAvailability(p.id),
        ]);
        if (!active) return;
        setActiveTotal(serviceResult.pagination.total);
        setServices(serviceResult.services);
        setAvailability(availabilityResult.availability);
      })
      .catch((caught) => { if (active) setError(messageForError(caught)); });
    return () => { active = false; };
  }, [user?.id]);
  if (error)
    return (
      <main className="business-page">
        <p className="error" role="alert">
          {error}
        </p>
      </main>
    );
  if (!provider)
    return (
      <main className="business-page">
        <p>Loading provider workspace…</p>
      </main>
    );
  const profileItems = [
    provider.businessName,
    provider.profileDescription,
    provider.experienceYears > 0,
    provider.profileImageUrl,
    services.length,
    availability.length,
  ];
  const completion = Math.round(
    (profileItems.filter(Boolean).length / profileItems.length) * 100,
  );
  const scheduleTimezone = availabilityTimezone(availability);
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return (
    <main className="business-page">
      <div className="business-shell">
        <section className="business-hero">
          <div>
            <p className="business-kicker">Provider workspace</p>
            <h1>Good day, {user?.displayName}</h1>
            <p>
              Keep your business profile, services and availability ready for
              customers.
            </p>
          </div>
          <Link className="primary-action" to="/provider/account">
            Manage account &amp; profile
          </Link>
        </section>
        <ProviderGettingStarted provider={provider} activeTotal={activeTotal} services={services} />
        <section className="stat-grid">
          <article>
            <span>Profile completion</span>
            <strong>{completion}%</strong>
            <div className="progress">
              <i style={{ width: `${completion}%` }} />
            </div>
          </article>
          <article>
            <span>Verification</span>
            <strong className="capitalize">
              {provider.verificationStatus}
            </strong>
            <small>Customer-facing status</small>
          </article>
          <article>
            <span>Active services</span>
            <strong>{services.length}</strong>
            <small>Visible service listings</small>
          </article>
          <article>
            <span>Customer rating</span>
            <strong>
              {provider.ratingAverage
                ? `${provider.ratingAverage.toFixed(1)} ★`
                : "New"}
            </strong>
            <small>{provider.ratingCount} reviews</small>
          </article>
        </section>
        <section className="business-card"><h2>Upcoming bookings</h2><UpcomingBookings role="provider" /></section>
        <div className="business-grid">
          <section className="business-card wide-card">
            <div className="card-heading">
              <div>
                <p className="business-kicker">Quick actions</p>
                <h2>Manage your business</h2>
              </div>
            </div>
            <div className="action-grid">
              <Link to="/provider/services/new">
                <b>＋</b>
                <strong>Add service</strong>
                <span>Create a priced listing</span>
              </Link>
              <Link to="/provider/account#services">
                <b>↗</b>
                <strong>Manage services</strong>
                <span>Edit active listings</span>
              </Link>
              <Link to="/provider/account#availability">
                <b>◷</b>
                <strong>Manage availability</strong>
                <span>Set working hours</span>
              </Link>
              <Link to={`/providers/${provider.id}`}>
                <b>◎</b>
                <strong>View public profile</strong>
                <span>See the customer view</span>
              </Link>
            </div>
          </section>
          <section className="business-card">
            <div className="card-heading">
              <div>
                <p className="business-kicker">Upcoming availability</p>
                <h2>Your working week</h2>
                <p>Times shown in {scheduleTimezone}</p>
              </div>
              <Link to="/provider/account#availability">Manage</Link>
            </div>
            {availability.filter((item) => !item.validFrom).length ? (
              <ul className="clean-list">
                {availability
                  .filter((item) => !item.validFrom)
                  .slice(0, 5)
                  .map((a) => (
                    <li key={a.id}>
                      <strong>{days[a.dayOfWeek]}</strong>
                      <span>
                        {a.isAvailable
                          ? `${a.startTime.slice(0, 5)}–${a.endTime.slice(0, 5)}`
                          : "Unavailable"}
                      </span>
                    </li>
                  ))}
              </ul>
            ) : (
              <p className="empty-copy">No working hours added yet.</p>
            )}
          </section>
          <section className="business-card">
            <div className="card-heading">
              <div>
                <p className="business-kicker">Public marketplace</p>
                <h2>Available requests</h2>
              </div>
              <Link to="/provider/requests">View requests</Link>
            </div>
            <div className="empty-panel">
              <b>↗</b>
              <strong>Discover service requests</strong>
              <p>
                Browse real public requests and submit a quote when your business is a good fit.
              </p>
              <Link className="secondary-action" to="/provider/requests">View available requests</Link>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
