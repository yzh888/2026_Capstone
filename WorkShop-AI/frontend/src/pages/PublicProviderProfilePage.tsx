import { ProviderRatings } from '../components/ratings/Ratings';
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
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
import { messageForError } from "../utils/errors";
import { formatMinorCurrency } from "../utils/currency";
import {
  availabilityTimezone,
  deviceTimezone,
  formatTimeRangeInZone,
} from "../utils/timezone";
const days = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
export function PublicProviderProfilePage() {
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
    [error, setError] = useState(""),
    [partialError, setPartialError] = useState("");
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
        if (failedCount) {
          setPartialError(`${failedCount} profile section${failedCount === 1 ? " is" : "s are"} temporarily unavailable.`);
        }
      })
      .catch((e) => setError(messageForError(e)));
  }, [id]);
  const areaNames = areas
    .map((a) => {
      const l = locations.find((x) => x.id === a.locationId);
      return l ? [l.city, l.district].filter(Boolean).join(" · ") : null;
    })
    .filter(Boolean);
  const activeServices = services.filter((service) => service.status === "active");
  const startingPrice = activeServices.length
    ? Math.min(...activeServices.map((service) => service.priceMinor))
    : null;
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
    : "Unavailable today";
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
    : "Unavailable today";
  if (error)
    return (
      <main className="public-profile-page">
        <p className="error">{error}</p>
      </main>
    );
  if (!provider)
    return (
      <main className="public-profile-page">
        <p>Loading provider profile…</p>
      </main>
    );
  return (
    <main className="public-profile-page">
      <header className="public-header">
        <Link className="brand" to="/">
          WorkShop AI
        </Link>
        <Link className="secondary-action" to="/">
          Back to marketplace
        </Link>
      </header>
      <div className="public-shell">
        {partialError && <p className="warning" role="status">{partialError} The remaining information is shown below.</p>}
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
              <span>Local professional</span>
            </div>
            <h1>{provider.businessName}</h1>
            <p className="public-hero-copy">
              View services, pricing, coverage and availability before getting
              in touch.
            </p>
          </div>
          <div className="public-actions">
            <button className="primary">Request quote</button>
            <button
              className="secondary"
              type="button"
              onClick={() => navigate(`/customer/messages/new?providerId=${encodeURIComponent(provider.id)}`)}
            >Message</button>
          </div>
        </section>
        <section className="public-key-facts" aria-label="Provider summary">
          <article>
            <span>Rating</span>
            <strong>
              {provider.ratingAverage
                ? `${provider.ratingAverage.toFixed(1)} ★`
                : "New provider"}
            </strong>
            <small>{provider.ratingCount} customer reviews</small>
          </article>
          <article>
            <span>Verification</span>
            <strong className={`verification-text ${provider.verificationStatus}`}>
              {provider.verificationStatus === "verified"
                ? "✓ Verified"
                : provider.verificationStatus}
            </strong>
            <small>Identity and credentials status</small>
          </article>
          <article>
            <span>Distance</span>
            <strong>Shown in search</strong>
            <small>Calculated from customer location</small>
          </article>
          <article>
            <span>Availability</span>
            <strong>{todaySummary}</strong>
            <small>Provider time · {scheduleTimezone}</small>
            {viewingTimezone !== scheduleTimezone && (
              <small>Your time · {todayDeviceSummary} · {viewingTimezone}</small>
            )}
          </article>
          <article>
            <span>Starting price</span>
            <strong>
              {startingPrice === null
                ? "Not listed"
                : formatMinorCurrency(startingPrice, activeServices[0]?.currency || "TRY")}
            </strong>
            <small>See service details below</small>
          </article>
        </section>
        <div className="public-grid">
          <div className="public-main">
            <section className="business-card">
              <p className="business-kicker">About</p>
              <h2>Professional introduction</h2>
              <p className="long-copy">
                {provider.profileDescription ||
                  "This provider has not added an introduction yet."}
              </p>
              <div className="fact-row">
                <span>Experience</span>
                <strong>{provider.experienceYears} years</strong>
              </div>
            </section>
            <section className="business-card">
              <div className="card-heading">
                <div>
                  <p className="business-kicker">Services</p>
                  <h2>Services &amp; pricing</h2>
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
                <p className="empty-copy">No active services listed.</p>
              )}
            </section>
            <section className="business-card">
              <div className="card-heading">
                <div>
                  <p className="business-kicker">Portfolio</p>
                  <h2>Recent work</h2>
                </div>
              </div>
              <div className="public-portfolio">
                {portfolio.map(
                  (i) =>
                    i.mediaUrl && (
                      <figure key={i.id}>
                        <img
                          src={i.mediaUrl}
                          alt={i.caption || "Recent project"}
                        />
                        <figcaption>{i.caption}</figcaption>
                      </figure>
                    ),
                )}
                {!portfolio.length && (
                  <p className="empty-copy">No portfolio images yet.</p>
                )}
              </div>
            </section>
            <section className="business-card">
              <ProviderRatings key={provider.id} providerId={provider.id} verificationStatus={provider.verificationStatus} />
              <p className="business-kicker">Reviews</p>
              <h2>Customer feedback</h2>
              {reviews.length ? (
                <div className="review-list">
                  {reviews.map((r) => (
                    <article key={r.id}>
                      <strong>{"★".repeat(r.overallRating)}</strong>
                      <p>{r.reviewText || "Customer rating"}</p>
                    </article>
                  ))}
                </div>
              ) : (
                <p className="empty-copy">No customer reviews yet.</p>
              )}
            </section>
          </div>
          <aside className="public-side">
            <section className="business-card">
              <h2>Service area</h2>
              <p>
                {areaNames.length
                  ? areaNames.join(", ")
                  : "Service area not added"}
              </p>
              {areas[0] && <small>Travels up to {areas[0].radiusKm} km</small>}
            </section>
            <section className="business-card">
              <h2>Availability</h2>
              {availability.filter((item) => !item.validFrom).length ? (
                <>
                  <ul className="clean-list">
                    {availability
                      .filter((a) => a.isAvailable && !a.validFrom)
                      .map((a) => (
                        <li key={a.id}>
                          <strong>{days[a.dayOfWeek]}</strong>
                          <span>
                            {a.startTime.slice(0, 5)}–{a.endTime.slice(0, 5)}
                          </span>
                        </li>
                      ))}
                  </ul>
                  <p className="availability-timezone">Weekly hours are shown in {scheduleTimezone}.</p>
                </>
              ) : (
                <p className="empty-copy">Availability not added.</p>
              )}
            </section>
            <section className="business-card">
              <h2>Certificates</h2>
              {credentials.length ? (
                <ul className="document-list">
                  {credentials.map((c) => (
                    <li key={c.id}>
                      <div>
                        <strong>
                          {c.verificationStatus === "verified" ? "✓ " : ""}
                          {c.credentialName || "Professional credential"}
                        </strong>
                        <span>{c.issuer || "Issuer not provided"}</span>
                      </div>
                      <span className={`status-chip ${c.verificationStatus}`}>
                        {c.verificationStatus}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="empty-copy">No public verified certificates.</p>
              )}
            </section>
          </aside>
        </div>
      </div>
    </main>
  );
}
