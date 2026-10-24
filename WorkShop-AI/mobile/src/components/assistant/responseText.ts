import { clarificationOptionKeys, clarificationQuestionKeys, replyMessages } from '../../api/aiV3Protocol';
import i18n, { formatLocale } from '../../i18n';
import type { AiRationale, AiRecommendation, Caveat, PublicResponse, TaskField } from '../../types/aiV3';
import type { UserMessage } from '../../utils/errors';

// Display text for AI V3 responses in the current language, ported from the Web
// assistant components. Fixed server texts are translated by their stable values;
// anything unrecognised (user text, business names, free server text) is shown as sent.

function known(key: string | undefined, fallback: string) {
  return key && i18n.exists(key) ? i18n.t(key) : fallback;
}

export function replyText(response: PublicResponse) {
  return known(replyMessages[response.status] === response.message ? `assistant.reply.${response.status}` : undefined, response.message);
}

export function questionText(question: string) {
  const key = clarificationQuestionKeys[question];
  return known(key && `assistant.questions.${key}`, question);
}

/** Label for a clarification option; the canonical English value is still what gets sent back. */
export function optionText(option: string) {
  const key = clarificationOptionKeys[option];
  return known(key && `assistant.options.${key}`, option);
}

export function fieldText(field: TaskField) {
  return i18n.t(`assistant.fields.${field}`, { defaultValue: field.replaceAll('_', ' ') });
}

/** Known caveat codes are shown in the current language; anything else keeps the server text. */
export function caveatText(caveat: Caveat) {
  return known(`assistant.caveats.${caveat.code}`, caveat.message);
}

export function oneDecimal(value: number) {
  return new Intl.NumberFormat(formatLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value);
}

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

function factValue(path: string, value: string) {
  if (numberPaths.includes(path)) return localNumber(value);
  if (!translatedValuePaths.includes(path)) return value;
  let parsed: unknown;
  try { parsed = JSON.parse(value); } catch { return value; }
  const raw = String(parsed);
  const label = known(`assistant.rationale.values.${raw}`, raw);
  // An untranslated label keeps the server's literal value, so English matches the server text exactly.
  return label === raw ? value : label;
}

function factText(fact: { path: string; value: string }, card: AiRecommendation) {
  if (fact.path === '/service/price_minor') return i18n.t('assistant.rationale.price', { value: fact.value, currency: card.service.reference_price.currency });
  if (fact.path === '/provider/rating_average' && card.rating.count === 0) return i18n.t('assistant.rationale.noRatings');
  const key = factKeys[fact.path];
  return key ? i18n.t(`assistant.rationale.facts.${key}`, { value: factValue(fact.path, fact.value) }) : null;
}

/** Builds the rationale sentence from its relation and facts; the need description stays as given. Falls back to the server text. */
export function rationaleText(reason: AiRationale, card: AiRecommendation) {
  if (!reason.facts?.length || !reason.need_description) return reason.text;
  const facts = reason.facts.map(fact => factText(fact, card));
  if (facts.some(fact => fact === null)) return reason.text;
  return `${facts.join('; ')}. ${i18n.t(`assistant.rationale.relation.${reason.relation}`, { need: reason.need_description })}`;
}

/** Seeded categories have translations keyed by slug; any other category keeps its stored name. */
export function categoryText(name: string, slug?: string | null) {
  const key = slug || name.trim().toLowerCase().replace(/\s+/g, '-');
  return i18n.t(`categories.${key}`, { defaultValue: name });
}

/**
 * assistantSchedule throws fixed English messages (its Web twin shares the same tests), so
 * each one is matched to its key in the English assistant.schedule texts and shown in any language.
 */
export function scheduleErrorMessage(error: unknown): UserMessage {
  const english = i18n.getResource('en', 'translation', 'assistant.schedule') as Record<string, string>;
  const key = error instanceof Error ? Object.keys(english).find(name => english[name] === error.message) : undefined;
  return { key: key ? `assistant.schedule.${key}` : 'assistant.mobile.scheduleCheck' };
}
