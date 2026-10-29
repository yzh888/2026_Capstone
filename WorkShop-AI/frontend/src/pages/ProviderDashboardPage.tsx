import { ProviderGettingStarted } from '../components/onboarding/GettingStarted';
import { UpcomingBookings } from '../components/bookings/BookingShared';
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { providerApi } from "../api/provider";
import { useAuth } from "../auth/AuthContext";
import type { Availability, ProviderProfile, Service } from "../types/api";
import { userMessageText, type UserMessage } from "../utils/errors";
import { availabilityTimezone, weekdayName } from "../utils/timezone";
import { formatLocale } from "../i18n";

function formatRating(value: number) {
  return new Intl.NumberFormat(formatLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value);
}

export function ProviderDashboardPage() {
  const { user } = useAuth();
  return user ? <ProviderDashboard key={user.id} /> : null;
}
function ProviderDashboard() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [provider, setProvider] = useState<ProviderProfile | null>(null);
  const [activeTotal, setActiveTotal] = useState<number | null>(null);
  const [services, setServices] = useState<Service[]>([]);
  const [availability, setAvailability] = useState<Availability[]>([]);
  const [error, setError] = useState<UserMessage | null>(null);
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
      .catch((caught) => { if (active) setError({ error: caught }); });
    return () => { active = false; };
  }, [user?.id]);
  if (error)
    return (
      <main className="business-page">
        <p className="error" role="alert">
          {userMessageText(error)}
        </p>
      </main>
    );
  if (!provider)
    return (
      <main className="business-page">
        <p>{t("providerWorkspace.dashboard.loading")}</p>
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
  return (
    <main className="business-page">
      <div className="business-shell">
        <section className="business-hero">
          <div>
            <p className="business-kicker">{t("providerWorkspace.dashboard.kicker")}</p>
            <h1>{t("providerWorkspace.dashboard.greeting", { name: user?.displayName ?? "" })}</h1>
            <p>{t("providerWorkspace.dashboard.intro")}</p>
          </div>
          <Link className="primary-action" to="/provider/account">
            {t("providerWorkspace.dashboard.manageAccount")}
          </Link>
        </section>
        <ProviderGettingStarted provider={provider} activeTotal={activeTotal} services={services} />
        <section className="stat-grid">
          <article>
            <span>{t("providerWorkspace.dashboard.profileCompletion")}</span>
            <strong>{completion}%</strong>
            <div className="progress">
              <i style={{ width: `${completion}%` }} />
            </div>
          </article>
          <article>
            <span>{t("providerWorkspace.dashboard.verification")}</span>
            <strong className="capitalize">
              {t(`providerWorkspace.verificationStatus.${provider.verificationStatus}`, {
                defaultValue: provider.verificationStatus,
              })}
            </strong>
            <small>{t("providerWorkspace.dashboard.verificationHint")}</small>
          </article>
          <article>
            <span>{t("providerWorkspace.dashboard.activeServices")}</span>
            <strong>{services.length}</strong>
            <small>{t("providerWorkspace.dashboard.activeServicesHint")}</small>
          </article>
          <article>
            <span>{t("providerWorkspace.dashboard.rating")}</span>
            <strong>
              {provider.ratingAverage
                ? `${formatRating(provider.ratingAverage)} ★`
                : t("providerWorkspace.dashboard.newRating")}
            </strong>
            <small>{t("providerWorkspace.dashboard.reviews", { count: provider.ratingCount })}</small>
          </article>
        </section>
        <section className="business-card"><h2>{t("providerWorkspace.dashboard.upcomingBookings")}</h2><UpcomingBookings role="provider" /></section>
        <div className="business-grid">
          <section className="business-card wide-card">
            <div className="card-heading">
              <div>
                <p className="business-kicker">{t("providerWorkspace.dashboard.quickActions")}</p>
                <h2>{t("providerWorkspace.dashboard.manageBusiness")}</h2>
              </div>
            </div>
            <div className="action-grid">
              <Link to="/provider/services/new">
                <b>＋</b>
                <strong>{t("providerWorkspace.dashboard.addService")}</strong>
                <span>{t("providerWorkspace.dashboard.addServiceHint")}</span>
              </Link>
              <Link to="/provider/account#services">
                <b>↗</b>
                <strong>{t("providerWorkspace.dashboard.manageServices")}</strong>
                <span>{t("providerWorkspace.dashboard.manageServicesHint")}</span>
              </Link>
              <Link to="/provider/account#availability">
                <b>◷</b>
                <strong>{t("providerWorkspace.dashboard.manageAvailability")}</strong>
                <span>{t("providerWorkspace.dashboard.manageAvailabilityHint")}</span>
              </Link>
              <Link to={`/providers/${provider.id}`}>
                <b>◎</b>
                <strong>{t("providerWorkspace.dashboard.viewProfile")}</strong>
                <span>{t("providerWorkspace.dashboard.viewProfileHint")}</span>
              </Link>
            </div>
          </section>
          <section className="business-card">
            <div className="card-heading">
              <div>
                <p className="business-kicker">{t("providerWorkspace.dashboard.availabilityKicker")}</p>
                <h2>{t("providerWorkspace.dashboard.workingWeek")}</h2>
                <p>{t("providerWorkspace.dashboard.timesShownIn", { timezone: scheduleTimezone })}</p>
              </div>
              <Link to="/provider/account#availability">{t("providerWorkspace.dashboard.manage")}</Link>
            </div>
            {availability.filter((item) => !item.validFrom).length ? (
              <ul className="clean-list">
                {availability
                  .filter((item) => !item.validFrom)
                  .slice(0, 5)
                  .map((a) => (
                    <li key={a.id}>
                      <strong>{weekdayName(a.dayOfWeek, "short")}</strong>
                      <span>
                        {a.isAvailable
                          ? `${a.startTime.slice(0, 5)}–${a.endTime.slice(0, 5)}`
                          : t("providerWorkspace.common.unavailable")}
                      </span>
                    </li>
                  ))}
              </ul>
            ) : (
              <p className="empty-copy">{t("providerWorkspace.dashboard.noHours")}</p>
            )}
          </section>
          <section className="business-card">
            <div className="card-heading">
              <div>
                <p className="business-kicker">{t("providerWorkspace.dashboard.marketplaceKicker")}</p>
                <h2>{t("providerWorkspace.dashboard.availableRequests")}</h2>
              </div>
              <Link to="/provider/requests">{t("providerWorkspace.dashboard.viewRequests")}</Link>
            </div>
            <div className="empty-panel">
              <b>↗</b>
              <strong>{t("providerWorkspace.dashboard.discoverTitle")}</strong>
              <p>{t("providerWorkspace.dashboard.discoverCopy")}</p>
              <Link className="secondary-action" to="/provider/requests">{t("providerWorkspace.dashboard.viewAvailableRequests")}</Link>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
