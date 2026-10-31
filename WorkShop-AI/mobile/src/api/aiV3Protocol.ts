import type { AiConversation, ConversationPage, PublicResponse, TurnResult } from '../types/aiV3';
import { TranslatableError } from '../utils/errors';

/** Whole-message location confirmations accepted by the backend with context.location. */
export const locationConfirmationText: Readonly<Record<'en' | 'tr', string>> = {
  en: 'Use this service location',
  tr: 'Bu hizmet konumunu kullan',
};

type Operation = 'create' | 'read' | 'submit' | 'public_response';
export class AiV3ProtocolError extends TranslatableError {
  constructor(public readonly operation: Operation) {
    super('assistant.errors.protocol');
    this.name = 'AiV3ProtocolError';
  }
}

// Mirrors the current backend public/task schemas. Validators inspect values;
// they never manufacture defaults, strip facts, reorder cards or retain payloads.
function check(condition: unknown): asserts condition { if (!condition) throw new Error('Invalid V3 DTO.'); }
function object(value: unknown, keys: readonly string[], optional: readonly string[] = []) {
  check(value !== null && typeof value === 'object' && !Array.isArray(value));
  const record = value as Record<string, unknown>;
  check(keys.every(key => Object.hasOwn(record, key)) && Object.keys(record).every(key => keys.includes(key) || optional.includes(key)));
  return record;
}
function text(value: unknown, max = 6000, min = 0) {
  check(typeof value === 'string'); check(value.length >= min && value.length <= max); return value;
}
function number(value: unknown, min = 0, max = Infinity) { check(typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max); }
function integer(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER) { number(value, min, max); check(Number.isSafeInteger(value)); }
function oneOf(value: unknown, values: readonly unknown[]) { check(values.includes(value)); }
function boolean(value: unknown) { check(typeof value === 'boolean'); }
function authority(value: unknown) {
  const a = object(value, ['status', 'revision']); oneOf(a.status, ['unconfirmed', 'pending', 'active']); integer(a.revision, 0, 2147483647);
  if (a.status === 'active') check((a.revision as number) >= 1);
}
function nullable(value: unknown, validate: (value: unknown) => void) { if (value !== null) validate(value); }
function array(value: unknown, validate: (value: unknown) => void, max: number, min = 0) {
  check(Array.isArray(value)); check(value.length >= min && value.length <= max); value.forEach(validate); return value;
}
function unique(values: unknown[]) { check(new Set(values).size === values.length); }
const UUID = /^([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/i;
function uuid(value: unknown) { check(UUID.test(text(value, 36, 36))); }
function timestamp(value: unknown) {
  const stamp = text(value, Infinity, 1);
  const match = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.\d+)?)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(stamp);
  check(match && Number.isFinite(Date.parse(stamp)));
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  check(month >= 1 && month <= 12 && day >= 1 && day <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]);
}
function timezone(value: unknown) {
  const zone = text(value, 64, 1); check(zone === 'UTC' || zone.includes('/'));
  new Intl.DateTimeFormat('en', { timeZone: zone }).format();
}
function currency(value: unknown) { check(/^[A-Z]{3}$/.test(text(value, 3, 3))); }
function country(value: unknown) { check(/^[A-Z]{2}$/.test(text(value, 2, 2))); }
const fields = ['problem_description', 'category_ids', 'location_ref', 'budget_min_minor', 'budget_max_minor', 'currency', 'starts_at', 'ends_at', 'timezone', 'urgency', 'needs', 'require_schedule_overlap', 'verified_only'] as const;
const statuses = ['processing', 'completed', 'failed', 'interrupted'];
const precision = ['user_point', 'area_centre'];
const caveatCodes = ['reference_price_only', 'quote_required', 'availability_not_reserved', 'availability_unknown', 'approximate_location', 'distance_to_area_centre', 'capability_provider_reported', 'no_reviews', 'incomplete_candidate_set', 'facts_changed'];
const questionFields: Record<string, readonly string[]> = {
  'What type of local service do you need?': ['category_ids'],
  'Is the leak coming from a tap or from the drain?': ['category_ids', 'problem_description'],
  'What part of the electrical installation needs attention?': ['category_ids', 'problem_description'],
  'What needs cleaning, and how large is the area?': ['category_ids', 'problem_description'],
  'Which city or district is this service needed in?': ['location_ref'],
  'Which city or district is the leaking sink in?': ['location_ref'],
  'Which of the locations you mentioned should I use?': ['location_ref'],
  'What would you like repaired or changed?': ['problem_description', 'category_ids'],
  'What budget range would you like to use?': ['budget_min_minor', 'budget_max_minor', 'currency'],
  'Which currency is your budget in?': ['currency'],
  'What date and time interval do you want to use?': ['starts_at', 'ends_at'],
  'Which timezone should I use for that interval?': ['timezone'],
  'How urgent is the work?': ['urgency'],
  'Are there any specific requirements for the work?': ['needs'],
  'What specific requirements do you have?': ['needs'],
  'Should I keep the current service objective and add details, or would you like to confirm a replacement in Search?': ['needs', 'problem_description'],
  'Do you want only verified providers?': ['verified_only'],
  'Is published schedule overlap a requirement?': ['require_schedule_overlap'],
  'Would you like to adjust your service requirements or location?': ['category_ids', 'location_ref', 'needs'],
};
/** Stable translation keys for the closed clarification questions; the question text itself stays the protocol value. */
export const clarificationQuestionKeys: Readonly<Record<string, string>> = {
  'What type of local service do you need?': 'serviceType',
  'Is the leak coming from a tap or from the drain?': 'leakSource',
  'What part of the electrical installation needs attention?': 'electricalPart',
  'What needs cleaning, and how large is the area?': 'cleaningScope',
  'Which city or district is this service needed in?': 'location',
  'Which city or district is the leaking sink in?': 'sinkLocation',
  'Which of the locations you mentioned should I use?': 'whichLocation',
  'What would you like repaired or changed?': 'repairScope',
  'What budget range would you like to use?': 'budgetRange',
  'Which currency is your budget in?': 'budgetCurrency',
  'What date and time interval do you want to use?': 'interval',
  'Which timezone should I use for that interval?': 'intervalTimezone',
  'How urgent is the work?': 'urgency',
  'Are there any specific requirements for the work?': 'hasRequirements',
  'What specific requirements do you have?': 'requirements',
  'Do you want only verified providers?': 'verifiedOnly',
  'Is published schedule overlap a requirement?': 'scheduleOverlap',
  'Would you like to adjust your service requirements or location?': 'adjustSearch',
};
export const clarificationOptionKeys: Readonly<Record<string, string>> = {
  Tap: 'tap', Drain: 'drain', 'Not sure': 'notSure', Low: 'low', Normal: 'normal', High: 'high', Yes: 'yes', No: 'no',
};
/** The fixed English reply each status carries; other text is shown as sent. */
export const replyMessages: Readonly<Record<string, string>> = {
  clarification: 'Please answer the task question to continue.',
  out_of_scope: 'I can help with local service requests in Türkiye.',
  unavailable: 'AI assistance is unavailable. You can use manual search.',
  recommendations: 'Grounded provider options for your task. Reference prices require a quote.',
  no_match: 'No eligible match was found under the current confirmed constraints.',
};
function taskState(value: unknown) {
  const t = object(value, [...fields, 'source_refs', 'metadata']);
  nullable(t.problem_description, value => { const s = text(value, 2000, 1); check(s.trim() === s); });
  unique(array(t.category_ids, uuid, 6)); nullable(t.location_ref, v => text(v, 160, 1));
  nullable(t.budget_min_minor, integer); nullable(t.budget_max_minor, integer); nullable(t.currency, currency);
  nullable(t.starts_at, timestamp); nullable(t.ends_at, timestamp); nullable(t.timezone, timezone);
  nullable(t.urgency, v => oneOf(v, ['low', 'normal', 'high']));
  const needs = array(t.needs, v => { const n = object(v, ['id', 'description', 'importance']); text(n.id, 80, 1); const s = text(n.description, 500, 1); check(s.trim() === s); oneOf(n.importance, ['hard', 'preference']); }, 12);
  unique(needs.map(n => (n as Record<string, unknown>).id)); boolean(t.require_schedule_overlap); boolean(t.verified_only);
  array(t.source_refs, v => { const r = object(v, ['field', 'message_id', 'quote']); oneOf(r.field, fields); uuid(r.message_id); text(r.quote, 2000, 1); }, 40);
  const m = object(t.metadata, ['schema_version', 'revision', 'locale', 'field_status', 'location', 'pending_clarification'], ['location_authority']);
  if (Object.hasOwn(m, 'location_authority')) authority(m.location_authority);
  oneOf(m.schema_version, ['ai-v3-task-v1']); integer(m.revision); nullable(m.locale, v => text(v, 35, 2));
  const confirmed = object(m.field_status, fields); fields.forEach(f => oneOf(confirmed[f], ['unknown', 'inferred', 'user_confirmed']));
  nullable(m.location, v => {
    const l = object(v, ['ref', 'source', 'precision', 'source_id', 'latitude', 'longitude', 'country_code', 'city', 'district']);
    text(l.ref, 160, 1); oneOf(l.source, ['user_selected_coordinates', 'database_location']); oneOf(l.precision, precision); nullable(l.source_id, uuid);
    number(l.latitude, -90, 90); number(l.longitude, -180, 180); nullable(l.country_code, country); nullable(l.city, v => text(v, 120, 1)); nullable(l.district, v => text(v, 120, 1));
    check(l.ref === t.location_ref);
  });
  check((t.location_ref === null) === (m.location === null));
  if ((m.location_authority as { status: string } | undefined)?.status === 'active') check(t.location_ref !== null && confirmed.location_ref === 'user_confirmed');
  nullable(m.pending_clarification, v => { const c = object(v, ['assistant_message_id', 'missing_fields', 'question']); uuid(c.assistant_message_id); array(c.missing_fields, f => oneOf(f, fields), fields.length); text(c.question, 500, 1); });
  check((t.starts_at === null) === (t.ends_at === null));
  if (t.starts_at !== null) check(Date.parse(t.ends_at as string) > Date.parse(t.starts_at as string));
  if (t.budget_min_minor !== null && t.budget_max_minor !== null) check((t.budget_min_minor as number) <= (t.budget_max_minor as number));
}
function caveat(value: unknown) { const c = object(value, ['code', 'message']); oneOf(c.code, caveatCodes); text(c.message, 500); }
function rationale(value: unknown) {
  const r = object(value, ['need_id', 'relation', 'evidence_ids', 'text'], ['facts', 'need_description']);
  text(r.need_id, 80, 1); oneOf(r.relation, ['supports_need', 'possible_fit', 'tradeoff', 'insufficient_evidence']); array(r.evidence_ids, uuid, 8, 1); text(r.text);
  if (Object.hasOwn(r, 'facts')) array(r.facts, v => { const f = object(v, ['path', 'value']); text(f.path, 80, 1); text(f.value, 500); }, 8, 1);
  if (Object.hasOwn(r, 'need_description')) text(r.need_description, 500, 1);
}
function card(value: unknown) {
  const c = object(value, ['provider_id', 'service_id', 'rank', 'business_name', 'experience_years', 'verification_status', 'rating', 'service', 'coverage', 'availability', 'rationales', 'caveats', 'evidence_ids', 'observed_at', 'expires_at']);
  uuid(c.provider_id); uuid(c.service_id); integer(c.rank, 1, 5); text(c.business_name); integer(c.experience_years, 0, 100); oneOf(c.verification_status, ['unverified', 'pending', 'verified']);
  const r = object(c.rating, ['average', 'count', 'label']); nullable(r.average, v => number(v, 0, 5)); integer(r.count); oneOf(r.label, ['No ratings yet', 'Aggregate listing rating']);
  const s = object(c.service, ['title', 'category', 'reference_price'], ['description']); text(s.title);
  if (Object.hasOwn(s, 'description')) check(text(s.description, 6000, 1).trim().length > 0);
  const category = object(s.category, ['id', 'name', 'slug']); uuid(category.id); text(category.name); text(category.slug);
  const price = object(s.reference_price, ['minor', 'currency', 'semantics']); check(/^\d+$/.test(text(price.minor, 19, 1))); currency(price.currency); oneOf(price.semantics, ['reference']);
  const area = object(c.coverage, ['city', 'district', 'country_code', 'distance_km', 'radius_km', 'coverage', 'distance_basis', 'location_precision']);
  text(area.city); nullable(area.district, v => text(v)); country(area.country_code); number(area.distance_km); number(area.radius_km, Number.MIN_VALUE); oneOf(area.coverage, [true]); oneOf(area.distance_basis, ['service_area_centre']); oneOf(area.location_precision, precision);
  nullable(c.availability, v => { const a = object(v, ['starts_at', 'ends_at', 'timezone', 'published_overlap_minutes', 'free_overlap_minutes', 'status', 'reservation_guaranteed']); timestamp(a.starts_at); timestamp(a.ends_at); timezone(a.timezone); integer(a.published_overlap_minutes); integer(a.free_overlap_minutes); oneOf(a.status, ['published_overlap', 'no_overlap', 'unknown']); oneOf(a.reservation_guaranteed, [false]); });
  array(c.rationales, rationale, 5, 1);
  array(c.caveats, caveat, 10); array(c.evidence_ids, uuid, 160); timestamp(c.observed_at); timestamp(c.expires_at);
}
function pricingResponse(value: unknown) {
  const r = object(value, ['status', 'clarification', 'message', 'next_action', 'task_revision', 'pricing', 'metadata'], ['product_version', 'quotation', 'source', 'scope_choice', 'analytics', 'provider_price']);
  oneOf(r.status, ['pricing_analysis']); check(r.clarification === null); text(r.message, 2000, 1); integer(r.task_revision);
  const m = object(r.metadata, ['schema_version', 'prompt_version', 'location_authority', 'validated_at']);
  oneOf(m.schema_version, ['ai-v3-pricing-response-v1a']); oneOf(m.prompt_version, ['ai-v3-pricing-prompt-v1a']); authority(m.location_authority); timestamp(m.validated_at);
  const p = object(r.pricing, ['schema_version', 'outcome', 'context', 'data_source', 'accounting', 'freshness', 'statistics', 'reasons', 'limitations', 'method', 'computed_at', 'expires_at']);
  oneOf(p.schema_version, ['pricing-insight-public-v1a']); oneOf(p.outcome, ['ok', 'insufficient_data']); timestamp(p.computed_at); timestamp(p.expires_at);
  check(Date.parse(p.expires_at as string) > Date.parse(p.computed_at as string));
  check(Date.parse(m.validated_at as string) >= Date.parse(p.computed_at as string) && Date.parse(m.validated_at as string) < Date.parse(p.expires_at as string));
  oneOf(r.next_action, [p.outcome === 'ok' ? 'review_price_reference' : 'manual_search']);
  function money(v: unknown) { const s = text(v, 19, 1); check(/^(0|[1-9]\d*)$/.test(s) && BigInt(s) <= 9223372036854775807n); return s; }
  function priceCurrency(v: unknown) { const c = object(v, ['code', 'fraction_digits', 'registry_version']); currency(c.code); integer(c.fraction_digits, 0, 6); text(c.registry_version, 80, 1); }
  const c = object(p.context, ['categories', 'geography', 'comparison']);
  array(c.categories, v => { const a = object(v, ['id', 'label']); uuid(a.id); text(a.label, 160, 1); }, 6, 1);
  nullable(c.geography, v => { const g = object(v, ['country_code', 'city', 'district', 'input_precision', 'match_basis', 'population_claim']); nullable(g.country_code, country); nullable(g.city, x => text(x, 160, 1)); nullable(g.district, x => text(x, 160, 1)); nullable(g.input_precision, x => oneOf(x, precision)); oneOf(g.match_basis, ['published_provider_service_area']); oneOf(g.population_claim, ['eligible_serviceable_listing_subset']); });
  nullable(c.comparison, v => {
    const x = object(v, ['currency', 'basis', 'scope']); priceCurrency(x.currency);
    const b = object(x.basis, ['price_kind', 'unit', 'quantity']); oneOf(b.price_kind, ['fixed', 'rate', 'starting']); oneOf(b.unit, ['job', 'hour', 'item', 'square_metre']); check(/^(?:[1-9][0-9]{0,8}(?:\.[0-9]{0,5}[1-9])?|0\.[0-9]{0,5}[1-9])$/.test(text(b.quantity, 20, 1)));
    const s = object(x.scope, ['scope_key', 'scope_version', 'label', 'inclusions', 'terms_key', 'terms_version']); for (const k of ['scope_key', 'scope_version', 'terms_key', 'terms_version']) text(s[k], 80, 1); text(s.label, 160, 1);
    const inc = object(s.inclusions, ['labor', 'materials', 'tax', 'travel']); Object.values(inc).forEach(value => oneOf(value, ['included', 'excluded', 'not_applicable']));
  });
  const source = object(p.data_source, ['basis', 'population', 'claim']); oneOf(source.basis, ['provider_listing']); oneOf(source.population, ['marketplace_public_listings', 'synthetic_fixture']); oneOf(source.claim, ['provider_reported_listing_reference']);
  const a = object(p.accounting, ['candidate_count', 'sample_count', 'independent_provider_count', 'excluded_count', 'counts_state', 'cohort_state', 'distribution_unit', 'geographic_exclusions']);
  for (const k of ['candidate_count', 'sample_count', 'independent_provider_count', 'excluded_count', 'geographic_exclusions']) nullable(a[k], v => integer(v, 0, 256));
  oneOf(a.counts_state, ['exact', 'not_evaluated', 'incomplete']); oneOf(a.cohort_state, ['not_requested', 'complete', 'truncated']); oneOf(a.distribution_unit, ['provider_median']);
  const f = object(p.freshness, ['source_read_at', 'oldest_price_verified_at', 'newest_price_verified_at']); Object.values(f).forEach(v => nullable(v, timestamp));
  const method = object(p.method, ['algorithm_version', 'median_method', 'quantile_method', 'rounding_method', 'policy_version']);
  oneOf(method.algorithm_version, ['provider-balanced-listing-v1']); oneOf(method.median_method, ['exact-middle-v1']); oneOf(method.quantile_method, ['linear-rank-nminus1-v1']); oneOf(method.rounding_method, ['minor-half-even-v1']); nullable(method.policy_version, v => text(v, 80, 1));
  const reasons = array(p.reasons, v => check(/^[A-Z_]+$/.test(text(v, 80, 1))), 24);
  const limits = array(p.limitations, v => { const l = object(v, ['code', 'message']); check(/^[A-Z_]+$/.test(text(l.code, 100, 1))); text(l.message, 300, 1); }, 16, 1) as Record<string, unknown>[];
  check(limits.some(l => l.code === 'NOT_PAID_MARKET_DATA') && limits.some(l => l.code === 'LISTING_REFERENCE_NOT_JOB_QUOTE'));
  check((source.population === 'synthetic_fixture') === limits.some(l => l.code === 'SYNTHETIC_DEMONSTRATION_ONLY'));
  if (p.outcome === 'ok') {
    check((source.population === 'synthetic_fixture' || r.product_version === 'pricing-product-v2') && reasons.length === 0 && a.counts_state === 'exact' && a.cohort_state === 'complete' && (a.sample_count as number) > 0);
    const s = object(p.statistics, ['median_minor', 'lower_minor', 'upper_minor', 'interval_label']); money(s.median_minor); money(s.lower_minor); money(s.upper_minor); oneOf(s.interval_label, ['empirical middle-half provider interval']); check(BigInt(s.lower_minor as string) <= BigInt(s.median_minor as string) && BigInt(s.median_minor as string) <= BigInt(s.upper_minor as string));
  } else check(p.statistics === null && reasons.length > 0);
  if (r.product_version !== undefined) {
    oneOf(r.product_version, ['pricing-product-v1', 'pricing-product-v2']); check(r.quotation !== undefined);
    const details = r.product_version === 'pricing-product-v2' ? object(r.quotation, ['comparison', 'absolute_difference', 'percentage_difference', 'median_relation', 'interval_position', 'message']) : null;
    const q = (details ? details.comparison : r.quotation) as Record<string, unknown>;
    if (q.status === 'not_requested') object(q, ['status']);
    else if (q.status === 'cannot_compare') { object(q, ['status', 'reason']); oneOf(q.reason, ['UNKNOWN_QUOTE_TERMS', 'QUOTE_NOT_CURRENT', 'CONTEXT_MISMATCH', 'REFERENCE_UNAVAILABLE']); }
    else {
      object(q, ['status', 'quote_id', 'amount_minor', 'currency', 'reference_median_exact', 'difference_from_median', 'claim', 'message']); oneOf(q.status, ['compared']); check(p.outcome === 'ok'); uuid(q.quote_id); money(q.amount_minor); priceCurrency(q.currency);
      const e = object(q.reference_median_exact, ['numerator', 'denominator']), d = object(q.difference_from_median, ['numerator', 'denominator']);
      check(/^(0|[1-9]\d{0,19})$/.test(text(e.numerator, 20, 1)) && /^[1-8]$/.test(text(e.denominator, 1, 1)));
      check(/^-?(0|[1-9]\d{0,20})$/.test(text(d.numerator, 22, 1)) && d.numerator !== '-0' && d.denominator === e.denominator);
      check(BigInt(d.numerator as string) === BigInt(q.amount_minor as string) * BigInt(e.denominator as string) - BigInt(e.numerator as string));
      oneOf(q.claim, ['difference_from_provider_listed_reference_not_fairness_verdict']); text(q.message, 600, 1);
    }
    if (details) {
      const fraction = (v: unknown) => { const x = object(v, ['numerator', 'denominator']); check(/^-?(0|[1-9]\d{0,39})$/.test(text(x.numerator, 41, 1)) && x.numerator !== '-0' && /^[1-9]\d{0,39}$/.test(text(x.denominator, 40, 1))); return { n: BigInt(x.numerator as string), d: BigInt(x.denominator as string) }; };
      if (q.status !== 'compared') ['absolute_difference', 'percentage_difference', 'median_relation', 'interval_position', 'message'].forEach(key => check(details[key] === null));
      else {
        const signed = q.difference_from_median as { numerator: string; denominator: string }, median = q.reference_median_exact as { numerator: string; denominator: string };
        const n = BigInt(signed.numerator), d = BigInt(signed.denominator), abs = fraction(details.absolute_difference);
        check(abs.n >= 0n && abs.n * d === (n < 0n ? -n : n) * abs.d);
        if (BigInt(median.numerator) === 0n) check(details.percentage_difference === null);
        else { const pct = fraction(details.percentage_difference); check(pct.n * BigInt(median.numerator) === n * 100n * pct.d); }
        oneOf(details.median_relation, [n < 0n ? 'below' : n > 0n ? 'above' : 'equal']); oneOf(details.interval_position, ['above', 'below', 'within']); text(details.message, 1000, 1);
      }
      const src = object(r.source, ['evidence_version', 'catalogue_version', 'admitted_classes']);
      oneOf(src.evidence_version, ['pricing-aggregate-evidence-v3']); text(src.catalogue_version, 80, 1); array(src.admitted_classes, v => oneOf(v, ['provider_declared', 'independently_verified']), 2, 1);
      if (r.provider_price !== undefined) {
        const price = r.provider_price as Record<string, unknown>;
        if (price.status === 'available') {
          object(price, ['status', 'service_id', 'provider_id', 'amount_minor', 'currency', 'source_class', 'confirmed_at', 'claim']);
          uuid(price.service_id); uuid(price.provider_id); money(price.amount_minor); priceCurrency(price.currency); timestamp(price.confirmed_at); check(c.comparison !== null);
          const expected = (c.comparison as { currency: Record<string, unknown> }).currency, actual = price.currency as Record<string, unknown>;
          check(['code', 'fraction_digits', 'registry_version'].every(k => actual[k] === expected[k]));
          oneOf(price.source_class, src.admitted_classes as string[]); oneOf(price.claim, ['current_provider_listing_not_paid_job_price']);
        } else { object(price, ['status']); oneOf(price.status, ['not_requested', 'unavailable']); }
      }
      const choice = object(r.scope_choice, ['status', 'question', 'options']); oneOf(choice.status, ['confirmed', 'required']);
      nullable(choice.question, v => text(v, 400, 1)); const options = array(choice.options, v => { const x = object(v, ['id', 'label']); text(x.id, 80, 1); text(x.label, 160, 1); }, 256);
      check(choice.status === 'required' ? choice.question !== null && p.outcome !== 'ok' : choice.question === null && options.length === 0);
      const an = object(r.analytics, ['schema_version', 'population', 'policy_version', 'history', 'time', 'demand', 'forecast']);
      oneOf(an.schema_version, ['pricing-observed-analytics-v1']); oneOf(an.population, [source.population]); nullable(an.policy_version, v => text(v, 80, 1));
      const history = object(an.history, ['status', 'periods', 'change', 'claim']); oneOf(history.status, ['observed_changes', 'insufficient_history', 'unavailable']); oneOf(history.claim, ['observed_provider_listing_changes_not_market_trend']);
      const periods = array(history.periods, v => { const x = object(v, ['start', 'end', 'provider_count', 'sample_count', 'median_minor', 'median_exact']); timestamp(x.start); timestamp(x.end); check((x.start as string) < (x.end as string)); integer(x.provider_count, 2, 256); integer(x.sample_count, 2, 256); check((x.provider_count as number) <= (x.sample_count as number)); money(x.median_minor); const exact = fraction(x.median_exact); check(exact.n >= 0n && exact.d <= 8n); }, 12);
      if (history.status === 'observed_changes') { check(periods.length >= 2); const change = fraction(history.change), first = fraction((periods[0] as Record<string, unknown>).median_exact), last = fraction((periods.at(-1) as Record<string, unknown>).median_exact); check(change.n * first.d * last.d === (last.n * first.d - first.n * last.d) * change.d); }
      else check(periods.length === 0 && history.change === null);
      const time = object(an.time, ['status', 'timezone', 'dynamic_surcharges', 'message']); oneOf(time.status, ['observed_period_comparison', 'insufficient_data', 'unavailable']); oneOf(time.timezone, ['UTC']); oneOf(time.dynamic_surcharges, ['unsupported']); text(time.message, 300, 1); check((time.status === 'observed_period_comparison') === (history.status === 'observed_changes'));
      const demand = object(an.demand, ['status', 'definition', 'timezone', 'buckets']); oneOf(demand.status, ['observed', 'insufficient_history', 'low_volume', 'incomplete_period', 'unavailable']); oneOf(demand.definition, ['first_submitted_request_including_later_cancellations']); oneOf(demand.timezone, ['UTC']);
      const buckets = array(demand.buckets, v => { const x = object(v, ['start', 'end', 'count']); timestamp(x.start); timestamp(x.end); integer(x.count, 0, 1000000); check(Date.parse(x.end as string) - Date.parse(x.start as string) === 86400000); }, 366);
      if (demand.status !== 'observed') check(buckets.length === 0);
      const forecast = an.forecast as Record<string, unknown>;
      if (forecast.status === 'forecast') {
        object(forecast, ['status', 'method', 'start', 'end', 'predicted_count', 'holdout_buckets', 'mae', 'naive_mae', 'claim']); check(demand.status === 'observed' && buckets.length > 0); timestamp(forecast.start); timestamp(forecast.end);
        check(forecast.start === (buckets.at(-1) as Record<string, unknown>).end && Date.parse(forecast.end as string) - Date.parse(forecast.start as string) === 86400000);
        integer(forecast.predicted_count, 0, 1000000); integer(forecast.holdout_buckets, 2, 90); const mae = fraction(forecast.mae), naive = fraction(forecast.naive_mae); check(mae.n >= 0n && naive.n >= 0n && mae.n * naive.d <= naive.n * mae.d); oneOf(forecast.claim, ['baseline_estimate_not_validated_market_accuracy']);
      } else { object(forecast, ['status', 'method']); oneOf(forecast.status, ['insufficient_history', 'model_quality_insufficient', 'unavailable']); }
      oneOf(forecast.method, ['seasonal_naive_v1']);
    } else check(r.source === undefined && r.scope_choice === undefined && r.analytics === undefined && r.provider_price === undefined);
  } else check(r.quotation === undefined && r.source === undefined && r.scope_choice === undefined && r.analytics === undefined && r.provider_price === undefined);
}
function publicResponse(value: unknown) {
  check(value !== null && typeof value === 'object');
  const status = (value as Record<string, unknown>).status;
  if (status === 'pricing_analysis') { pricingResponse(value); return; }
  const grounded = status === 'recommendations' || status === 'no_match';
  const r = object(value, grounded ? ['status', 'clarification', 'recommendations', 'message', 'next_action', 'task_revision', 'coverage', 'caveats', 'metadata'] : ['status', 'clarification', 'message', 'next_action', 'task_revision', 'metadata']);
  integer(r.task_revision); const m = object(r.metadata, ['prompt_version', 'schema_version'], ['location_authority']); nullable(m.prompt_version, v => text(v, 80));
  if (Object.hasOwn(m, 'location_authority')) authority(m.location_authority);
  if (grounded) {
    if (m.location_authority) check((m.location_authority as { status: string }).status === 'active');
    check(r.clarification === null); oneOf(m.schema_version, ['ai-v3-phase4-decision-v1']);
    oneOf(r.message, ['Grounded provider options for your task. Reference prices require a quote.', 'No eligible match was found under the current confirmed constraints.']);
    const cards = array(r.recommendations, card, 5); check((status === 'recommendations') === Boolean(cards.length));
    oneOf(r.next_action, [status === 'recommendations' ? 'contact_provider' : 'manual_search']);
    const pairs = cards.map((v, i) => { const c = v as Record<string, unknown>; check(c.rank === i + 1); return `${c.provider_id}:${c.service_id}`; }); unique(pairs);
    const coverage = object(r.coverage, ['basis', 'search_complete']); oneOf(coverage.basis, ['eligible_database_subset']); boolean(coverage.search_complete); array(r.caveats, caveat, 10);
  } else {
    oneOf(status, ['clarification', 'out_of_scope', 'unavailable']); oneOf(m.schema_version, ['ai-v3-phase3-decision-v1']);
    oneOf(r.message, ['Please answer the task question to continue.', 'I can help with local service requests in Türkiye.', 'AI assistance is unavailable. You can use manual search.']);
    oneOf(r.next_action, [status === 'clarification' ? 'answer_clarification' : 'manual_search']);
    if (status !== 'clarification') check(r.clarification === null);
    else {
      const c = object(r.clarification, ['question', 'missing_fields', 'options']); oneOf(c.question, Object.keys(questionFields));
      unique(array(c.missing_fields, f => oneOf(f, questionFields[c.question as string]), 3, 1));
      unique(array(c.options, o => oneOf(o, Object.keys(clarificationOptionKeys)), 4));
    }
  }
}
const conversationKeys = ['id', 'state_revision', 'task_state', 'created_at', 'updated_at'];
function conversation(value: unknown, page = false) {
  const c = object(value, page ? [...conversationKeys, 'messages', 'next_cursor'] : conversationKeys);
  uuid(c.id); integer(c.state_revision); taskState(c.task_state);
  check((c.task_state as { metadata: { revision: number } }).metadata.revision === c.state_revision);
  timestamp(c.created_at); timestamp(c.updated_at); return c;
}
function message(value: unknown) {
  const m = object(value, ['id', 'turn_id', 'sequence_no', 'role', 'text', 'response', 'status', 'error_code', 'created_at', 'finished_at'], ['historical', 'authoritative']);
  if (Object.hasOwn(m, 'historical') || Object.hasOwn(m, 'authoritative')) {
    check(m.role === 'assistant' && (m.response as { status?: string })?.status === 'pricing_analysis'); oneOf(m.historical, [true]); oneOf(m.authoritative, [false]);
  }
  uuid(m.id); uuid(m.turn_id); check(/^[1-9]\d*$/.test(text(m.sequence_no, 19, 1)) && BigInt(m.sequence_no as string) <= 9223372036854775807n);
  oneOf(m.role, ['user', 'assistant']); nullable(m.text, v => text(v, Infinity)); nullable(m.response, publicResponse); nullable(m.status, v => oneOf(v, statuses)); nullable(m.error_code, v => text(v, 80)); timestamp(m.created_at); nullable(m.finished_at, timestamp);
  if (m.role === 'user') { check(m.turn_id === m.id && m.response === null); oneOf(m.status, statuses); }
  else check(m.status === null && m.error_code === null);
}
function page(value: unknown) { const c = conversation(value, true); array(c.messages, message, 100); nullable(c.next_cursor, v => check(/^[1-9]\d{0,5}$/.test(text(v, 6, 1)))); }
function turn(value: unknown) { const t = object(value, ['conversation_id', 'turn_id', 'status', 'error_code', 'response']); uuid(t.conversation_id); uuid(t.turn_id); oneOf(t.status, statuses); nullable(t.error_code, v => text(v, 80)); nullable(t.response, publicResponse); }

function parse<T>(value: unknown, operation: Operation, validate: (value: unknown) => void): T {
  try { validate(value); return value as T; } catch { throw new AiV3ProtocolError(operation); }
}
function envelope<T>(value: unknown, operation: Operation, validate: (value: unknown) => void): T {
  const body = parse<Record<string, unknown>>(value, operation, v => object(v, ['data']));
  return parse<T>(body.data, operation, validate);
}
export const parseAiConversation = (value: unknown) => envelope<AiConversation>(value, 'create', conversation);
export const parseConversationPage = (value: unknown) => envelope<ConversationPage>(value, 'read', page);
export const parseTurnResult = (value: unknown) => envelope<TurnResult>(value, 'submit', turn);
export const parsePublicResponse = (value: unknown) => parse<PublicResponse>(value, 'public_response', publicResponse);
