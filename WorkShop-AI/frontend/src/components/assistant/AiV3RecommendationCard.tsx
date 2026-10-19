import type { AiRecommendation } from '../../types/aiV3';
import type { ServicePresentation } from '../../types/servicePresentation';
import { formatMinorCurrencyExact } from '../../utils/currency';
import { EvidenceDetails } from './EvidenceDetails';

export function toServicePresentation(r: AiRecommendation): ServicePresentation {
  return { serviceId: r.service_id, providerId: r.provider_id, title: r.service.title, businessName: r.business_name,
    ...(r.service.description === undefined ? {} : { description: r.service.description }),
    categoryId: r.service.category.id, categoryName: r.service.category.name, currency: r.service.reference_price.currency,
    priceMinor: r.service.reference_price.minor, referencePrice: true, ratingAverage: r.rating.average, ratingCount: r.rating.count,
    verificationStatus: r.verification_status, distanceKm: r.coverage.distance_km, distanceBasis: r.coverage.distance_basis };
}
export function AiV3RecommendationCard({ recommendation: r, onDetails, detailsDisabled = false }: { recommendation: AiRecommendation; onDetails: (r: AiRecommendation) => void; detailsDisabled?: boolean }) {
  return <article className="assistant-recommendation" aria-label={`${r.business_name}: ${r.service.title}`}>
    <header><span>Option {r.rank}</span><h3>{r.service.title}</h3><p>{r.business_name}</p><small>{r.service.category.name}</small></header>
    <dl>
      <div><dt>Reference price — request a quote</dt><dd>{formatMinorCurrencyExact(r.service.reference_price.minor, r.service.reference_price.currency)}</dd></div>
      <div><dt>Rating</dt><dd>{r.rating.count === 0 ? 'No ratings yet' : r.rating.average === null ? 'Rating unavailable' : `${r.rating.average.toFixed(1)} / 5 (${r.rating.count} ratings)`}</dd></div>
      <div><dt>Verification</dt><dd>{r.verification_status}</dd></div>
      <div><dt>Experience</dt><dd>{r.experience_years} years</dd></div>
      <div><dt>Service coverage</dt><dd>{[r.coverage.district, r.coverage.city, r.coverage.country_code].filter(Boolean).join(', ')}</dd></div>
      <div><dt>Distance to service-area centre</dt><dd>{r.coverage.distance_km.toFixed(1)} km</dd></div>
      {r.availability && <div><dt>Schedule overlap — confirm with provider</dt><dd>{r.availability.status === 'unknown' ? 'Unknown' : r.availability.status === 'no_overlap' ? 'No observed overlap' : `${r.availability.free_overlap_minutes} minutes free published overlap`}. No slot is reserved.</dd></div>}
    </dl>
    <ul className="assistant-rationales">{r.rationales.map((reason, i) => <li key={i}><strong>{reason.relation.replaceAll('_', ' ')}</strong><p>{reason.text}</p></li>)}</ul>
    {r.caveats.length > 0 && <ul aria-label="Caveats">{r.caveats.map((c, i) => <li key={i}>{c.message}</li>)}</ul>}
    <EvidenceDetails recommendation={r} />
    <button type="button" className="secondary-action" disabled={detailsDisabled} onClick={() => onDetails(r)}>View details</button>
  </article>;
}
/** Array position is server authority; do not sort or drop any returned cards. */
export function AiV3RecommendationList({ recommendations, onDetails, detailsDisabled = false }: { recommendations: AiRecommendation[]; onDetails: (r: AiRecommendation) => void; detailsDisabled?: boolean }) {
  return <div className="assistant-recommendations">{recommendations.map((r, index) => <AiV3RecommendationCard key={`${r.service_id}:${index}`} recommendation={r} onDetails={onDetails} detailsDisabled={detailsDisabled} />)}</div>;
}
