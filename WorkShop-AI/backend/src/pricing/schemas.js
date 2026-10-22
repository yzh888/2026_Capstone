'use strict';

const { z } = require('zod');
const {
  MAX_MINOR, MINOR_PATTERN, gcd, contextDigest, policyDigest,
  compare, rational, roundHalfEven,
} = require('./primitives');

const MAX_CANDIDATES = 256;
const ANALYSIS_REASONS = Object.freeze([
  'POLICY_NOT_APPROVED', 'POLICY_NOT_EFFECTIVE', 'POLICY_ENVIRONMENT_MISMATCH', 'POLICY_EXCEEDS_RESOURCE_LIMIT',
  'AMBIGUOUS_SERVICE_CONTEXT', 'COMPARISON_CONTEXT_UNVERIFIED', 'GEOGRAPHIC_CONTEXT_UNRESOLVED',
  'UNSUPPORTED_CURRENCY', 'UNSUPPORTED_PRICING_BASIS',
  'COHORT_TRUNCATED', 'SOURCE_PROVENANCE_UNVERIFIED', 'UNRESOLVED_COMPARABILITY', 'UNKNOWN_PRICE_FRESHNESS',
  'NO_COMPARABLE_SAMPLES', 'INSUFFICIENT_SAMPLES', 'INSUFFICIENT_PROVIDERS',
]);
const REASON_STAGE = Object.freeze(Object.fromEntries(ANALYSIS_REASONS.map((reason, index) =>
  [reason, index < 4 ? 'policy' : index < 9 ? 'context' : 'cohort'])));
const OBSERVATION_REASONS = Object.freeze([
  'INELIGIBLE_SERVICE', 'INACTIVE_CATEGORY', 'INACTIVE_ACCOUNT', 'MISSING_PROVIDER_ROLE', 'INELIGIBLE_PROVIDER',
  'NONPUBLIC_SOURCE', 'NO_EVIDENCED_COVERAGE', 'MISSING_AREA_COORDINATES', 'CURRENCY_MISMATCH', 'UNKNOWN_CURRENCY',
  'UNKNOWN_PRICING_BASIS', 'BASIS_MISMATCH', 'QUANTITY_MISMATCH', 'UNKNOWN_SCOPE', 'SCOPE_MISMATCH',
  'UNKNOWN_INCLUSIONS', 'INCLUSIONS_MISMATCH', 'INVALID_AMOUNT', 'ZERO_EXCLUDED_BY_POLICY',
  'FUTURE_SOURCE_TIMESTAMP', 'STALE_PRICE', 'UNKNOWN_PRICE_FRESHNESS', 'SOURCE_PROVENANCE_UNVERIFIED',
]);
const LIMITATIONS = Object.freeze([
  'LISTING_REFERENCE_NOT_JOB_QUOTE', 'NOT_PAID_MARKET_DATA', 'ELIGIBLE_DATABASE_SUBSET_ONLY',
  'PROVIDER_PROFILE_COUNT_NOT_STATISTICAL_INDEPENDENCE', 'PROVIDER_BALANCED_STATISTICS',
  'COVERAGE_IS_PROVIDER_REPORTED', 'APPROXIMATE_LOCATION', 'GEOGRAPHIC_RECORDS_EXCLUDED',
  'INCOMPARABLE_RECORDS_EXCLUDED', 'DISPLAY_ROUNDED_TO_MINOR_UNIT', 'NO_DEMAND_OR_TIME_ADJUSTMENT',
  'SYNTHETIC_DEMONSTRATION_ONLY',
]);
const REQUIRED_LIMITATIONS = LIMITATIONS.slice(0, 5);
const orderedUnique = (items, order) => items.every((item, i) =>
  i === 0 || order.indexOf(items[i - 1]) < order.indexOf(item));
const sortedUnique = items => items.every((item, i) => i === 0 || items[i - 1] < item);
const issue = (ctx, message, path = []) => ctx.addIssue({ code: 'custom', message, path });
const obj = shape => z.object(shape).strict();
const safeInt = z.number().refine(v => Number.isSafeInteger(v) && v >= 0 && !Object.is(v, -0), 'Use a nonnegative safe integer.');
const positiveInt = safeInt.refine(v => v > 0);
const count = safeInt.refine(v => v <= MAX_CANDIDATES);
const uuid = z.string().uuid().refine(v => v === v.toLowerCase(), 'Use a canonical lowercase UUID.');
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const key = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,79}$/);
const version = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/);
const text = z.string().min(1).max(160).refine(v => v.trim() === v && !/[\p{Cc}]/u.test(v), 'Use trimmed plain text.');
const instant = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/).refine(v => {
  const ms = Date.parse(v);
  return Number.isFinite(ms) && new Date(ms).toISOString() === v;
}, 'Use a real canonical UTC millisecond timestamp.');
const minorSchema = z.string().regex(MINOR_PATTERN).refine(v =>
  MINOR_PATTERN.test(v) && BigInt(v) <= MAX_MINOR, 'Amount exceeds PostgreSQL nonnegative BIGINT range.');
const quantity = z.string().regex(/^(?:[1-9][0-9]{0,8}(?:\.[0-9]{0,5}[1-9])?|0\.[0-9]{0,5}[1-9])$/);
const population = z.enum(['marketplace_public_listings', 'synthetic_fixture']);
const environment = z.enum(['production', 'synthetic_test']);
const methods = {
  median_method: z.literal('exact-middle-v1'),
  quantile_method: z.literal('linear-rank-nminus1-v1'),
  rounding_method: z.literal('minor-half-even-v1'),
};

const currencySchema = obj({
  code: z.string().regex(/^[A-Z]{3}$/),
  fraction_digits: z.number().int().min(0).max(6),
  registry_version: version,
});
const basisSchema = obj({
  price_kind: z.enum(['fixed', 'rate', 'starting']),
  unit: z.enum(['job', 'hour', 'item', 'square_metre']),
  quantity,
});
const inclusion = z.enum(['included', 'excluded', 'not_applicable']);
const scopeSchema = obj({
  scope_key: key, scope_version: version, label: text,
  inclusions: obj({ labor: inclusion, materials: inclusion, tax: inclusion, travel: inclusion }),
  terms_key: key, terms_version: version,
});
const categorySchema = obj({ id: uuid, label: text, source_version: hash });
const comparisonSchema = obj({
  category_id: uuid, currency: currencySchema, basis: basisSchema, scope: scopeSchema,
  binding_kind: z.enum(['trusted_structured_selection', 'synthetic_fixture']), binding_ref: hash,
});
const geoSummarySchema = obj({
  country_code: z.string().regex(/^[A-Z]{2}$/).nullable(),
  city: text.nullable(), district: text.nullable(),
  input_precision: z.enum(['user_point', 'area_centre']).nullable(),
  match_basis: z.literal('published_provider_service_area'),
  population_claim: z.literal('eligible_serviceable_listing_subset'),
});
function coordinate(limit) {
  // V3 signs String(finiteNumber). Accept that exact round-trip spelling,
  // including small exponent values; never normalize a supplied string.
  // Existing canonical <=6-decimal strings and their hash bytes are unchanged.
  return z.string().max(32).refine(v => {
    const number = Number(v);
    return Number.isFinite(number) && !Object.is(number, -0)
      && Math.abs(number) <= Number(limit) && String(number) === v;
  }, 'Use canonical in-range coordinates.');
}
const geographySchema = obj({
  location_ref: z.string().min(1).max(160), authority_revision: safeInt,
  point: obj({ latitude: coordinate(90n), longitude: coordinate(180n) }).nullable(),
  source_version: hash, summary: geoSummarySchema,
});
const contextSchema = obj({
  context_version: z.literal('pricing-context-v1a'), context_hash: hash,
  categories: z.array(categorySchema).min(1).max(6).refine(v => sortedUnique(v.map(c => c.id)), 'Sort unique categories.'),
  geography: geographySchema.nullable(), comparison: comparisonSchema.nullable(),
  verified_only: z.boolean(), environment, source_population: population,
  requested_statistic: z.literal('provider_balanced_listing_reference'),
}).superRefine((value, ctx) => {
  try {
    if (value.context_hash !== contextDigest(value)) issue(ctx, 'Context digest does not match.', ['context_hash']);
  } catch { issue(ctx, 'Context is not canonical JSON.', ['context_hash']); }
});

const observationSchema = obj({
  observation_version: z.literal('pricing-observation-v1a'),
  service_id: uuid, provider_id: uuid, category_id: uuid, amount_minor: minorSchema,
  currency: currencySchema.nullable(), basis: basisSchema.nullable(), scope: scopeSchema.nullable(),
  eligibility: obj({
    service_active: z.boolean(), category_active: z.boolean(), account_active: z.boolean(),
    has_provider_role: z.boolean(), provider_operational: z.boolean(),
    verification_status: z.enum(['unverified', 'pending', 'verified', 'rejected', 'suspended']),
  }),
  coverage: obj({
    matching_area_ids: z.array(uuid).max(256).refine(sortedUnique, 'Sort unique area IDs.'),
    covering_area_found: z.boolean(), coordinates_verified: z.boolean(), source_versions_digest: hash,
  }),
  provenance: obj({
    basis: z.literal('provider_listing'), population, source_record_version: hash,
    metadata_binding: hash.nullable(), source_updated_at: instant, retrieved_at: instant,
    price_verified_at: instant.nullable(), verified_value_digest: hash.nullable(),
  }),
});
const observationReasonSchema = z.enum(OBSERVATION_REASONS);
const rejectedSourceSchema = obj({
  kind: z.literal('rejected_source'), service_id: uuid, provider_id: uuid, source_record_version: hash,
  reasons: z.array(observationReasonSchema).min(1).max(16)
    .refine(v => orderedUnique(v, OBSERVATION_REASONS), 'Use ordered unique reasons.'),
});
const candidateSchema = z.discriminatedUnion('kind', [
  obj({ kind: z.literal('normalized'), observation: observationSchema }), rejectedSourceSchema,
]);
const serviceId = entry => entry.kind === 'normalized' ? entry.observation.service_id : entry.service_id;
const cohortSchema = obj({
  batch_version: z.literal('pricing-cohort-v1a'),
  state: z.enum(['not_requested', 'complete', 'truncated']),
  acquired_at: instant.nullable(), population, query_identity: hash.nullable(),
  candidates: z.array(candidateSchema).max(256), has_more: z.boolean(),
  known_geography_exclusions: count.nullable(), snapshot_digest: hash.nullable(),
}).superRefine((value, ctx) => {
  if (value.state === 'not_requested') {
    if (value.acquired_at !== null || value.query_identity !== null || value.snapshot_digest !== null
      || value.candidates.length || value.has_more || value.known_geography_exclusions !== null) {
      issue(ctx, 'An unrequested batch cannot claim source acquisition.');
    }
  } else if (value.acquired_at === null || value.query_identity === null || value.snapshot_digest === null
    || value.has_more !== (value.state === 'truncated')) {
    issue(ctx, 'Acquired batch identity/completeness mismatch.');
  }
  if (value.state === 'truncated' && (value.candidates.length !== 256 || new Set(value.candidates.map(serviceId)).size !== 256)) {
    issue(ctx, 'A truncated batch retains exactly 256 distinct services.');
  }
});

const policySchema = obj({
  policy_id: key, policy_version: version, policy_digest: hash,
  environment,
  approval: obj({
    kind: z.enum(['backend_product_approved', 'test_only']), reference: text, approved_at: instant,
  }),
  valid_from: instant, valid_until: instant, source_population: population,
  currencies: z.array(currencySchema).min(1).max(16)
    .refine(v => sortedUnique(v.map(c => c.code)), 'Sort unique currency codes.'),
  min_sample_count: positiveInt, min_provider_count: positiveInt,
  max_price_age_seconds: positiveInt, evidence_ttl_seconds: positiveInt,
  zero_price_rule: z.enum(['allow_confirmed_zero', 'exclude_zero']),
  release_counts: z.literal('exact_public_listing_counts'),
  provider_weighting: z.literal('median_per_provider'),
  scope_match: z.literal('exact_versioned_scope'),
  geography_match: z.literal('published_coverage_haversine_v1'),
  ...methods, private_aggregation: z.literal('disabled'),
}).superRefine((value, ctx) => {
  if (value.valid_from >= value.valid_until) issue(ctx, 'Policy period must be positive.');
  try {
    if (value.policy_digest !== policyDigest(value)) issue(ctx, 'Policy digest does not match.', ['policy_digest']);
  } catch { issue(ctx, 'Policy is not canonical JSON.', ['policy_digest']); }
});
const policySlotSchema = z.discriminatedUnion('state', [
  obj({ state: z.literal('missing') }),
  obj({ state: z.literal('unapproved'), policy_id: key }),
  obj({ state: z.literal('approved'), value: policySchema }),
]);
const analysisInputSchema = obj({
  schema_version: z.literal('pricing-analysis-input-v1a'),
  context: contextSchema, policy: policySlotSchema, batch: cohortSchema, as_of: instant,
});

const unsigned = z.string().regex(/^(0|[1-9][0-9]{0,19})$/);
const exactMinorSchema = obj({ numerator: unsigned, denominator: z.string().regex(/^[1-8]$/) })
  .superRefine((value, ctx) => {
    if (!/^(0|[1-9][0-9]{0,19})$/.test(value.numerator) || !/^[1-8]$/.test(value.denominator)) return;
    const n = BigInt(value.numerator), d = BigInt(value.denominator);
    if (gcd(n, d) !== 1n || n > d * MAX_MINOR) issue(ctx, 'Use a reduced bounded nonnegative exact amount.');
  });
const toRational = value => rational(BigInt(value.numerator), BigInt(value.denominator));
const statisticSchema = obj({ exact_minor: exactMinorSchema, rounded_minor: minorSchema })
  .superRefine((value, ctx) => {
    if (!exactMinorSchema.safeParse(value.exact_minor).success || !minorSchema.safeParse(value.rounded_minor).success) return;
    if (roundHalfEven(toRational(value.exact_minor)).toString() !== value.rounded_minor) issue(ctx, 'Incorrect half-even rounding.');
  });
const statisticsSchema = obj({
  median: statisticSchema,
  reference_interval: obj({
    lower: statisticSchema, upper: statisticSchema,
    probabilities: z.tuple([z.literal('1/4'), z.literal('3/4')]),
    interpretation: z.literal('empirical_provider_median_interval'),
  }),
}).superRefine((value, ctx) => {
  const ordered = [value.reference_interval.lower, value.median, value.reference_interval.upper];
  if (ordered.every(s => statisticSchema.safeParse(s).success)
    && (compare(toRational(ordered[0].exact_minor), toRational(ordered[1].exact_minor)) > 0
      || compare(toRational(ordered[1].exact_minor), toRational(ordered[2].exact_minor)) > 0)) {
    issue(ctx, 'Statistics must be ordered lower <= median <= upper.');
  }
});
const contextSummarySchema = obj({
  categories: z.array(obj({ id: uuid, label: text })).min(1).max(6)
    .refine(v => sortedUnique(v.map(c => c.id)), 'Sort unique categories.'),
  geography: geoSummarySchema.nullable(),
  comparison: obj({ currency: currencySchema, basis: basisSchema, scope: scopeSchema }).nullable(),
});
const accountingSchema = obj({
  candidate_count: count.nullable(), sample_count: count.nullable(),
  independent_provider_count: count.nullable(), excluded_count: count.nullable(),
  counts_state: z.enum(['exact', 'not_evaluated', 'incomplete']),
  cohort_state: z.enum(['not_requested', 'complete', 'truncated']),
  distribution_unit: z.literal('provider_median'), geographic_exclusions: count.nullable(),
}).superRefine((v, ctx) => {
  const counts = [v.candidate_count, v.sample_count, v.independent_provider_count, v.excluded_count];
  if (v.counts_state === 'exact') {
    if (v.cohort_state !== 'complete' || counts.some(n => n === null)
      || v.candidate_count !== v.sample_count + v.excluded_count
      || v.independent_provider_count > v.sample_count
      || (v.sample_count === 0) !== (v.independent_provider_count === 0)) issue(ctx, 'Inconsistent exact accounting.');
  } else if (counts.some(n => n !== null) || v.geographic_exclusions !== null
    || v.cohort_state !== (v.counts_state === 'incomplete' ? 'truncated' : 'not_requested')) {
    issue(ctx, 'Incomplete or unqueried counts must remain unknown.');
  }
});
const freshnessSchema = obj({
  source_read_at: instant.nullable(),
  oldest_price_verified_at: instant.nullable(), newest_price_verified_at: instant.nullable(),
}).superRefine((v, ctx) => {
  if ((v.oldest_price_verified_at === null) !== (v.newest_price_verified_at === null)
    || (v.oldest_price_verified_at !== null && (v.source_read_at === null
      || v.oldest_price_verified_at > v.newest_price_verified_at || v.newest_price_verified_at > v.source_read_at))) {
    issue(ctx, 'Inconsistent attested freshness.');
  }
});
function supportedBasis(v) {
  return v.price_kind === 'fixed' && v.unit === 'job' && v.quantity === '1'
    || v.price_kind === 'rate' && ['hour', 'item', 'square_metre'].includes(v.unit);
}
const analysisResultSchema = obj({
  schema_version: z.literal('pricing-analysis-result-v1a'),
  algorithm_version: z.literal('provider-balanced-listing-v1'), ...methods,
  policy_version: version.nullable(), policy_digest: hash.nullable(), context: contextSummarySchema,
  status: z.enum(['ok', 'insufficient_data']),
  evaluation_stage: z.enum(['policy', 'context', 'cohort', 'statistics']),
  data_source: obj({ basis: z.literal('provider_listing'), population, claim: z.literal('provider_reported_listing_reference') }),
  accounting: accountingSchema, freshness: freshnessSchema, statistics: statisticsSchema.nullable(),
  reasons: z.array(z.enum(ANALYSIS_REASONS)).max(24).refine(v => orderedUnique(v, ANALYSIS_REASONS), 'Use ordered unique reasons.'),
  limitations: z.array(z.enum(LIMITATIONS)).min(1).max(16).refine(v => orderedUnique(v, LIMITATIONS), 'Use ordered unique limitations.'),
  computed_at: instant, expires_at: instant,
}).superRefine((v, ctx) => {
  if (v.expires_at <= v.computed_at || (v.policy_version === null) !== (v.policy_digest === null)) issue(ctx, 'Invalid result lifetime/policy identity.');
  if (!REQUIRED_LIMITATIONS.every(code => v.limitations.includes(code))
    || (v.data_source.population === 'synthetic_fixture') !== v.limitations.includes('SYNTHETIC_DEMONSTRATION_ONLY')) issue(ctx, 'Missing or mismatched provenance limitations.');
  if (v.freshness.source_read_at !== null && v.freshness.source_read_at > v.computed_at) issue(ctx, 'Future source read time.');
  if (v.status === 'ok') {
    if (v.evaluation_stage !== 'statistics' || v.statistics === null || v.reasons.length
      || v.policy_version === null || v.accounting.counts_state !== 'exact' || !(v.accounting.sample_count > 0)
      || !(v.accounting.independent_provider_count > 0) || v.context.categories.length !== 1
      || v.context.comparison === null || !supportedBasis(v.context.comparison.basis)
      || v.context.geography === null || v.context.geography.input_precision === null
      || v.freshness.oldest_price_verified_at === null) issue(ctx, 'Invalid successful analysis.');
  } else if (v.statistics !== null || v.evaluation_stage === 'statistics' || !v.reasons.length
    || v.reasons.some(reason => REASON_STAGE[reason] !== v.evaluation_stage)
    || (['policy', 'context'].includes(v.evaluation_stage) && v.accounting.counts_state !== 'not_evaluated')
    || (v.evaluation_stage === 'cohort' && v.accounting.counts_state === 'not_evaluated')) {
    issue(ctx, 'Invalid insufficient-data assessment.');
  }
  if (v.accounting.cohort_state === 'not_requested' && Object.values(v.freshness).some(t => t !== null)) issue(ctx, 'An unqueried result cannot claim freshness.');
  if (v.accounting.cohort_state === 'truncated' && (v.statistics !== null || !v.reasons.includes('COHORT_TRUNCATED')
    || v.freshness.oldest_price_verified_at !== null)) issue(ctx, 'Truncated input cannot release statistics.');
});
const unavailableResultSchema = obj({
  schema_version: z.literal('pricing-service-unavailable-v1a'), status: z.literal('unavailable'),
  code: z.enum(['PRICING_SOURCE_UNAVAILABLE', 'PRICING_SOURCE_INVALID', 'PRICING_RESOURCE_LIMIT', 'PRICING_TIMEOUT']),
  retryable_in_turn: z.literal(false), computed_at: instant,
  statistics: z.null(), accounting: z.null(), evidence_ref: z.null(),
});

class PricingInputValidationError extends TypeError {
  constructor(issues, code = 'PRICING_INPUT_INVALID') {
    super('Pricing input violates the standalone contract.');
    this.name = 'PricingInputValidationError';
    this.code = code;
    this.issues = issues.map(v => ({ path: v.path || [], code: v.code || 'custom' }));
  }
}
function parseAnalysisInput(input) {
  const result = analysisInputSchema.safeParse(input);
  if (!result.success) throw new PricingInputValidationError(result.error.issues);
  return result.data;
}
module.exports = {
  MAX_CANDIDATES, ANALYSIS_REASONS, REASON_STAGE, OBSERVATION_REASONS, LIMITATIONS, REQUIRED_LIMITATIONS,
  minorSchema, instantSchema: instant, currencySchema, basisSchema, scopeSchema, comparisonSchema,
  geographySchema, contextSchema, observationSchema, rejectedSourceSchema, candidateSchema, cohortSchema,
  policySchema, policySlotSchema, analysisInputSchema, exactMinorSchema, statisticSchema, statisticsSchema,
  contextSummarySchema, accountingSchema, freshnessSchema, analysisResultSchema, unavailableResultSchema,
  supportedBasis, PricingInputValidationError, parseAnalysisInput,
};

