import { ProviderRatings } from '../components/ratings/Ratings';
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { providerApi } from "../api/provider";
import type {
  Availability,
  Credential,
  Location,
  PortfolioItem,
  ProviderProfile,
  Review,
  Service,
  ServiceArea,
} from "../types/api";
import { userMessageText, type UserMessage } from "../utils/errors";
import { formatMinorCurrency } from "../utils/currency";
import { regionCurrency } from "../utils/currencies";
import { formatLocale } from "../i18n";

function formatRating(value: number) {
  return new Intl.NumberFormat(formatLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value);
}
import {
  availabilityTimezone,
  deviceTimezone,
  formatTimeRangeInZone,
} from "../utils/timezone";
const dayKeys = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;
export function PublicProviderProfilePage() {
  const { t, i18n } = useTranslation();
  const { id } = useParams();
  const navigate = useNavigate();
  const [provider, setProvider] = useState<ProviderProfile | null>(null),
    [services, setServices] = useState<Service[]>([]),
    [availability, setAvailability] = useState<Availability[]>([]),
    [areas, setAreas] = useState<ServiceArea[]>([]),
    [locations, setLocations] = useState<Location[]>([]),
    [credentials, setCredentials] = useState<Credential[]>([]),
    [portfolio, setPortfolio] = useState<PortfolioItem[]>([]),
    [reviews, setReviews] = useState<Review[]>([]),
    [error, setError] = useState<UserMessage | null>(null),
    [failedSections, setFailedSections] = useState(0);
  useEffect(() => {
    if (!id) return;
    providerApi
      .getPublic(id)
      .then(async ({ provider: p }) => {
        setProvider(p);
        const results = await Promise.allSettled([
          providerApi.listServices(p.id),
          providerApi.listAvailability(p.id),
          providerApi.listServiceAreas(p.id),
          providerApi.listLocations(),
          providerApi.listCredentials(p.id, false),
          providerApi.listPortfolio(p.id),
          providerApi.listReviews(p.id),
        ]);
        const [s, a, sa, l, c, po, r] = results;
        if (s.status === "fulfilled") setServices(s.value.services);
        if (a.status === "fulfilled") setAvailability(a.value.availability);
        if (sa.status === "fulfilled") setAreas(sa.value.serviceAreas);
        if (l.status === "fulfilled") setLocations(l.value.locations);
        if (c.status === "fulfilled") setCredentials(c.value.credentials);
        if (po.status === "fulfilled") setPortfolio(po.value.items);
        if (r.status === "fulfilled") setReviews(r.value.reviews);
        const failedCount = results.filter((result) => result.status === "rejected").length;
        setFailedSections(failedCount);
      })
      .catch((e) => setError({ error: e }));
  }, [id]);
  const areaNames = areas
    .map((a) => {
      const l = a.location ?? locations.find((x) => x.id === a.locationId);
      return l ? [l.city, l.district].filter(Boolean).join(" · ") : null;
    })
    .filter(Boolean);
  const activeServices = services.filter((service) => service.status === "active");
  // Amounts in different currencies cannot be compared, so the starting price is
  // the lowest one in a single currency: the viewer's own when the provider lists
  // in it, otherwise the currency of the first active service.
  const viewerCurrency = regionCurrency();
  const startingCurrency = activeServices.some((service) => service.currency === viewerCurrency)
    ? viewerCurrency
    : activeServices[0]?.currency ?? null;
  const startingPrice = startingCurrency === null
    ? null
    : Math.min(...activeServices
      .filter((service) => service.currency === startingCurrency)
      .map((service) => service.priceMinor));
  const scheduleTimezone = availabilityTimezone(availability);
  const viewingTimezone = deviceTimezone();
  const providerDateParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: scheduleTimezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  }).formatToParts(new Date());
  const datePart = (type: Intl.DateTimeFormatPartTypes) =>
    providerDateParts.find((part) => part.type === type)?.value || "";
  const todayKey = `${datePart("year")}-${datePart("month")}-${datePart("day")}`;
  const todayDayOfWeek = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(datePart("weekday"));
  const todayExceptions = availability.filter(
    (item) =>
      item.validFrom &&
      item.validFrom <= todayKey &&
      (!item.validUntil || item.validUntil >= todayKey) &&
      item.dayOfWeek === todayDayOfWeek,
  );
  const todayAvailability = todayExceptions.length
    ? todayExceptions.filter((item) => item.isAvailable)
    : availability.filter(
        (item) =>
          !item.validFrom &&
          item.dayOfWeek === todayDayOfWeek &&
          item.isAvailable,
      );
  const todaySummary = todayAvailability.length
    ? todayAvailability
        .map((item) => `${item.startTime.slice(0, 5)}–${item.endTime.slice(0, 5)}`)
        .join(", ")
    : t("profile.public.unavailableToday");
  const todayDeviceSummary = todayAvailability.length
    ? todayAvailability
        .map((item) => formatTimeRangeInZone(
          todayKey,
          item.startTime,
          item.endTime,
          scheduleTimezone,
          viewingTimezone,
        ))
        .join(", ")
    : t("profile.public.unavailableToday");
  if (error)
    return (
      <main className="public-profile-page" lang={i18n.language}>
        <p className="error">{userMessageText(error)}</p>
      </main>
    );
  if (!provider)
    return (
      <main className="public-profile-page" lang={i18n.language}>
        <p>{t("profile.public.loading")}</p>
      </main>
    );
  return (
    <main className="public-profile-page" lang={i18n.language}>
      <header className="public-header">
        <Link className="brand" to="/">
          WorkShop AI
        </Link>
        <Link className="secondary-action" to="/">
          {t("profile.public.backToMarketplace")}
        </Link>
      </header>
      <div className="public-shell">
        {failedSections > 0 && <p className="warning" role="status">{t("profile.public.partialError", { count: failedSections })} {t("profile.public.remainingShown")}</p>}
        <section className="public-hero">
          <div className="public-avatar">
            {provider.profileImageUrl ? (
              <img src={provider.profileImageUrl} alt="" />
            ) : (
              provider.businessName.slice(0, 2).toUpperCase()
            )}
          </div>
          <div className="public-identity">
            <div className="status-row">
              <span>{t("profile.public.localProfessional")}</span>
            </div>
            <h1>{provider.businessName}</h1>
            <p className="public-hero-copy">
              {t("profile.public.heroCopy")}
            </p>
          </div>
          <div className="public-actions">
            <button className="primary">{t("profile.public.requestQuote")}</button>
            <button
              className="secondary"
              type="button"
              onClick={() => navigate(`/customer/messages/new?providerId=${encodeURIComponent(provider.id)}`)}
            >{t("profile.public.message")}</button>
          </div>
        </section>
        <section className="public-key-facts" aria-label={t("profile.public.summaryLabel")}>
          <article>
            <span>{t("profile.public.rating")}</span>
            <strong>
              {provider.ratingAverage
                ? `${formatRating(provider.ratingAverage)} ★`
                : t("profile.public.newProvider")}
            </strong>
            <small>{t("profile.public.reviewCount", { count: provider.ratingCount })}</small>
          </article>
          <article>
            <span>{t("profile.public.verification")}</span>
            <strong className={`verification-text ${provider.verificationStatus}`}>
              {provider.verificationStatus === "verified"
                ? t("profile.public.verifiedBadge")
                : t(`profile.verificationStatus.${provider.verificationStatus}`, { defaultValue: provider.verificationStatus })}
            </strong>
            <small>{t("profile.public.verificationHint")}</small>
          </article>
          <article>
            <span>{t("profile.public.distance")}</span>
            <strong>{t("profile.public.shownInSearch")}</strong>
            <small>{t("profile.public.distanceHint")}</small>
          </article>
          <article>
            <span>{t("profile.public.availability")}</span>
            <strong>{todaySummary}</strong>
            <small>{t("profile.public.providerTime", { timezone: scheduleTimezone })}</small>
            {viewingTimezone !== scheduleTimezone && (
              <small>{t("profile.public.yourTime", { summary: todayDeviceSummary, timezone: viewingTimezone })}</small>
            )}
          </article>
          <article>
            <span>{t("profile.public.startingPrice")}</span>
            <strong>
              {startingPrice === null
                ? t("profile.public.notListed")
                : formatMinorCurrency(startingPrice, startingCurrency ?? "TRY")}
            </strong>
            <small>{t("profile.public.seeServices")}</small>
          </article>
        </section>
        <div className="public-grid">
          <div className="public-main">
            <section className="business-card">
              <p className="business-kicker">{t("profile.public.about")}</p>
              <h2>{t("profile.public.introduction")}</h2>
              <p className="long-copy">
                {provider.profileDescription ||
                  t("profile.public.noIntroduction")}
              </p>
              <div className="fact-row">
                <span>{t("profile.public.experience")}</span>
                <strong>{t("profile.public.experienceYears", { count: provider.experienceYears })}</strong>
              </div>
            </section>
            <section className="business-card">
              <div className="card-heading">
                <div>
                  <p className="business-kicker">{t("profile.public.services")}</p>
                  <h2>{t("profile.public.servicesPricing")}</h2>
                </div>
              </div>
              {activeServices.length ? (
                <div className="public-services">
                  {activeServices.map((s) => (
                    <article key={s.id}>
                      <div>
                        <h3>{s.title}</h3>
                        <p>{s.description}</p>
                      </div>
                      <strong>{formatMinorCurrency(s.priceMinor, s.currency)}</strong>
                    </article>
                  ))}
                </div>
              ) : (
                <p className="empty-copy">{t("profile.public.noServices")}</p>
              )}
            </section>
            <section className="business-card">
              <div className="card-heading">
                <div>
                  <p className="business-kicker">{t("profile.public.portfolio")}</p>
                  <h2>{t("profile.public.recentWork")}</h2>
                </div>
              </div>
              <div className="public-portfolio">
                {portfolio.map(
                  (i) =>
                    i.mediaUrl && (
                      <figure key={i.id}>
                        <img
                          src={i.mediaUrl}
                          alt={i.caption || t("profile.public.recentProject")}
                        />
                        <figcaption>{i.caption || t("profile.public.recentProject")}</figcaption>
                      </figure>
                    ),
                )}
                {!portfolio.length && (
                  <p className="empty-copy">{t("profile.public.noPortfolio")}</p>
                )}
              </div>
            </section>
            <section className="business-card">
              <ProviderRatings key={provider.id} providerId={provider.id} verificationStatus={provider.verificationStatus} />
              <p className="business-kicker">{t("profile.public.reviews")}</p>
              <h2>{t("profile.public.customerFeedback")}</h2>
              {reviews.length ? (
                <div className="review-list">
                  {reviews.map((r) => (
                    <article key={r.id}>
                      <strong>{"★".repeat(r.overallRating)}</strong>
                      <p>{r.reviewText || t("profile.public.customerRating")}</p>
                    </article>
                  ))}
                </div>
              ) : (
                <p className="empty-copy">{t("profile.public.noReviews")}</p>
              )}
            </section>
          </div>
          <aside className="public-side">
            <section className="business-card">
              <h2>{t("profile.public.serviceArea")}</h2>
              <p>
                {areaNames.length
                  ? areaNames.join(", ")
                  : t("profile.public.noServiceArea")}
              </p>
              {areas[0] && <small>{t("profile.public.travelsUpTo", { radius: areas[0].radiusKm })}</small>}
            </section>
            <section className="business-card">
              <h2>{t("profile.public.availability")}</h2>
              {availability.filter((item) => !item.validFrom).length ? (
                <>
                  <ul className="clean-list">
                    {availability
                      .filter((a) => a.isAvailable && !a.validFrom)
                      .map((a) => (
                        <li key={a.id}>
                          <strong>{t(`profile.public.days.${dayKeys[a.dayOfWeek]}`)}</strong>
                          <span>
                            {a.startTime.slice(0, 5)}–{a.endTime.slice(0, 5)}
                          </span>
                        </li>
                      ))}
                  </ul>
                  <p className="availability-timezone">{t("profile.public.weeklyTimezone", { timezone: scheduleTimezone })}</p>
                </>
              ) : (
                <p className="empty-copy">{t("profile.public.noAvailability")}</p>
              )}
            </section>
            <section className="business-card">
              <h2>{t("profile.public.certificates")}</h2>
              {credentials.length ? (
                <ul className="document-list">
                  {credentials.map((c) => (
                    <li key={c.id}>
                      <div>
                        <strong>
                          {c.verificationStatus === "verified" ? "✓ " : ""}
                          {c.credentialName || t("profile.public.professionalCredential")}
                        </strong>
                        <span>{c.issuer || t("profile.public.issuerMissing")}</span>
                      </div>
                      <span className={`status-chip ${c.verificationStatus}`}>
                        {t(`profile.verificationStatus.${c.verificationStatus}`, { defaultValue: c.verificationStatus })}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="empty-copy">{t("profile.public.noCertificates")}</p>
              )}
            </section>
          </aside>
        </div>
      </div>
    </main>
  );
}
