import type { AiRecommendation } from '../../types/aiV3';
import type { ServicePresentation } from '../../types/servicePresentation';
import { formatMinorCurrencyExact } from '../../utils/currency';
import { EvidenceDetails } from './EvidenceDetails';
import { useTranslation } from 'react-i18next';
import { formatLocale } from '../../i18n';
import { categoryLabel } from '../../utils/category';

const oneDecimal = (value: number) => new Intl.NumberFormat(formatLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value);

export function toServicePresentation(r: AiRecommendation): ServicePresentation {
  return { serviceId: r.service_id, providerId: r.provider_id, title: r.service.title, businessName: r.business_name,
    categoryId: r.service.category.id, categoryName: r.service.category.name, currency: r.service.reference_price.currency,
    priceMinor: r.service.reference_price.minor, referencePrice: true, ratingAverage: r.rating.average, ratingCount: r.rating.count,
    verificationStatus: r.verification_status, distanceKm: r.coverage.distance_km, distanceBasis: r.coverage.distance_basis };
}
export function AiV3RecommendationCard({ recommendation: r, onDetails }: { recommendation: AiRecommendation; onDetails: (r: AiRecommendation) => void }) {
  const { t } = useTranslation();
  const availability = r.availability && (r.availability.status === 'unknown' ? t('assistant.card.availabilityUnknown') : r.availability.status === 'no_overlap' ? t('assistant.card.availabilityNoOverlap') : t('assistant.card.availabilityOverlap', { minutes: r.availability.free_overlap_minutes }));
  return <article className="assistant-recommendation" aria-label={`${r.business_name}: ${r.service.title}`}>
    <header><span>{t('assistant.card.option', { rank: r.rank })}</span><h3>{r.service.title}</h3><p>{r.business_name}</p><small>{categoryLabel(r.service.category.name, r.service.category.slug)}</small></header>
    <dl>
      <div><dt>{t('assistant.card.referencePrice')}</dt><dd>{formatMinorCurrencyExact(r.service.reference_price.minor, r.service.reference_price.currency)}</dd></div>
      <div><dt>{t('assistant.card.rating')}</dt><dd>{r.rating.count === 0 ? t('assistant.card.noRatings') : r.rating.average === null ? t('assistant.card.ratingUnavailable') : t('assistant.card.ratingValue', { average: oneDecimal(r.rating.average), ratings: r.rating.count })}</dd></div>
      <div><dt>{t('assistant.card.verification')}</dt><dd>{t(`assistant.card.verificationStatus.${r.verification_status}`)}</dd></div>
      <div><dt>{t('assistant.card.experience')}</dt><dd>{t('assistant.card.experienceYears', { years: r.experience_years })}</dd></div>
      <div><dt>{t('assistant.card.coverage')}</dt><dd>{[r.coverage.district, r.coverage.city, r.coverage.country_code].filter(Boolean).join(', ')}</dd></div>
      <div><dt>{t('assistant.card.distance')}</dt><dd>{t('assistant.card.distanceValue', { distance: oneDecimal(r.coverage.distance_km) })}</dd></div>
      {availability && <div><dt>{t('assistant.card.schedule')}</dt><dd>{t('assistant.card.noSlotReserved', { status: availability })}</dd></div>}
    </dl>
    <ul className="assistant-rationales">{r.rationales.map((reason, i) => <li key={i}><strong>{t(`assistant.card.relation.${reason.relation}`)}</strong><p>{reason.text}</p></li>)}</ul>
    {r.caveats.length > 0 && <ul aria-label={t('assistant.card.caveats')}>{r.caveats.map((c, i) => <li key={i}>{c.message}</li>)}</ul>}
    <EvidenceDetails recommendation={r} />
    <button type="button" className="secondary-action" onClick={() => onDetails(r)}>{t('assistant.card.viewDetails')}</button>
  </article>;
}
/** Array position is server authority; do not sort or drop any returned cards. */
export function AiV3RecommendationList({ recommendations, onDetails }: { recommendations: AiRecommendation[]; onDetails: (r: AiRecommendation) => void }) {
  return <div className="assistant-recommendations">{recommendations.map((r, index) => <AiV3RecommendationCard key={`${r.service_id}:${index}`} recommendation={r} onDetails={onDetails} />)}</div>;
}
