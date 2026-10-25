import type { i18n as I18n } from 'i18next';
import type { AiRationale, AiRecommendation, Caveat } from '../../types/aiV3';
import type { ServicePresentation } from '../../types/servicePresentation';
import { formatMinorCurrencyExact } from '../../utils/currency';
import { EvidenceDetails } from './EvidenceDetails';
import { useTranslation } from 'react-i18next';
import { formatLocale } from '../../i18n';
import { categoryLabel } from '../../utils/category';

const oneDecimal = (value: number) => new Intl.NumberFormat(formatLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value);

const factKeys: Record<string, string> = {
  '/service/title': 'serviceTitle', '/service/description': 'serviceDescription', '/service/skills': 'serviceSkills',
  '/provider/profile_description': 'profileDescription', '/provider/experience_years': 'experienceYears',
  '/provider/verification_status': 'verificationStatus', '/provider/rating_average': 'ratingAverage',
  '/provider/rating_count': 'ratingCount', '/service/currency': 'currency', '/coverage/distance_km': 'distanceKm',
  '/coverage/radius_km': 'radiusKm', '/coverage/coverage': 'coverage',
  '/availability/published_overlap_minutes': 'publishedOverlap', '/availability/free_overlap_minutes': 'freeOverlap',
  '/availability/status': 'availabilityStatus',
};
const translatedValuePaths = ['/provider/verification_status', '/coverage/coverage', '/availability/status'];
const numberPaths = ['/provider/experience_years', '/provider/rating_average', '/provider/rating_count', '/coverage/distance_km',
  '/coverage/radius_km', '/availability/published_overlap_minutes', '/availability/free_overlap_minutes'];

// Only the decimal separator follows the language; digits and precision stay exactly as the server sent them.
function localNumber(value: string) {
  const number = Number(value);
  if (value.trim() === '' || !Number.isFinite(number)) return value;
  return new Intl.NumberFormat(formatLocale(), { useGrouping: false, maximumFractionDigits: 20 }).format(number);
}

function translate(i18n: I18n, key: string, values: Record<string, string> = {}) {
  return i18n.t(key as never, values) as string;
}
/** Known caveat codes are shown in the current language; anything else keeps the server text. */
export function caveatText(i18n: I18n, caveat: Caveat) {
  const key = `assistant.caveats.${caveat.code}`;
  return i18n.exists(key) ? translate(i18n, key) : caveat.message;
}
function factValue(i18n: I18n, path: string, value: string) {
  if (numberPaths.includes(path)) return localNumber(value);
  if (!translatedValuePaths.includes(path)) return value;
  let parsed: unknown;
  try { parsed = JSON.parse(value); } catch { return value; }
  const raw = String(parsed), key = `assistant.rationale.values.${raw}`;
  const label = i18n.exists(key) ? translate(i18n, key) : raw;
  // An untranslated label keeps the server's literal value, so English matches the server text exactly.
  return label === raw ? value : label;
}
function factText(i18n: I18n, fact: { path: string; value: string }, r: AiRecommendation) {
  if (fact.path === '/service/price_minor') return translate(i18n, 'assistant.rationale.price', { value: fact.value, currency: r.service.reference_price.currency });
  if (fact.path === '/provider/rating_average' && r.rating.count === 0) return translate(i18n, 'assistant.rationale.noRatings');
  const key = factKeys[fact.path];
  return key ? translate(i18n, `assistant.rationale.facts.${key}`, { value: factValue(i18n, fact.path, fact.value) }) : null;
}
/** Renders the rationale sentence from its relation and fact parameters; the need description stays as given. Falls back to the server text. */
export function rationaleText(i18n: I18n, reason: AiRationale, r: AiRecommendation) {
  if (!reason.facts?.length || !reason.need_description) return reason.text;
  const facts = reason.facts.map(fact => factText(i18n, fact, r));
  if (facts.some(fact => fact === null)) return reason.text;
  return `${facts.join('; ')}. ${translate(i18n, `assistant.rationale.relation.${reason.relation}`, { need: reason.need_description })}`;
}
export function toServicePresentation(r: AiRecommendation): ServicePresentation {
  return { serviceId: r.service_id, providerId: r.provider_id, title: r.service.title, businessName: r.business_name,
    ...(r.service.description === undefined ? {} : { description: r.service.description }),
    categoryId: r.service.category.id, categoryName: r.service.category.name, currency: r.service.reference_price.currency,
    priceMinor: r.service.reference_price.minor, referencePrice: true, ratingAverage: r.rating.average, ratingCount: r.rating.count,
    verificationStatus: r.verification_status, distanceKm: r.coverage.distance_km, distanceBasis: r.coverage.distance_basis };
}
export function AiV3RecommendationCard({ recommendation: r, onDetails, detailsDisabled = false }: { recommendation: AiRecommendation; onDetails: (r: AiRecommendation) => void; detailsDisabled?: boolean }) {
  const { t, i18n } = useTranslation();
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
    <ul className="assistant-rationales">{r.rationales.map((reason, i) => <li key={i}><strong>{t(`assistant.card.relation.${reason.relation}`)}</strong><p>{rationaleText(i18n, reason, r)}</p></li>)}</ul>
    {r.caveats.length > 0 && <ul aria-label={t('assistant.card.caveats')}>{r.caveats.map((c, i) => <li key={i}>{caveatText(i18n, c)}</li>)}</ul>}
    <EvidenceDetails recommendation={r} />
    <button type="button" className="secondary-action" disabled={detailsDisabled} onClick={() => onDetails(r)}>{t('assistant.card.viewDetails')}</button>
  </article>;
}
/** Array position is server authority; do not sort or drop any returned cards. */
export function AiV3RecommendationList({ recommendations, onDetails, detailsDisabled = false }: { recommendations: AiRecommendation[]; onDetails: (r: AiRecommendation) => void; detailsDisabled?: boolean }) {
  return <div className="assistant-recommendations">{recommendations.map((r, index) => <AiV3RecommendationCard key={`${r.service_id}:${index}`} recommendation={r} onDetails={onDetails} detailsDisabled={detailsDisabled} />)}</div>;
}
