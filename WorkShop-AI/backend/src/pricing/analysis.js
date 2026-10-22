'use strict';

// Trust precondition: callers supply normalized observations and policy from a trusted
// boundary. This numerical module cannot authenticate people, approval or real data.
const {
  parseAnalysisInput, analysisResultSchema, supportedBasis, PricingInputValidationError,
  ANALYSIS_REASONS, LIMITATIONS, REQUIRED_LIMITATIONS,
} = require('./schemas');
const { canonicalStringify, priceValueDigest, rational, median, quantile, statisticValue, formatMinor } = require('./primitives');

const equal = (a, b) => canonicalStringify(a) === canonicalStringify(b);
const validationFailure = (path, code = 'PRICING_INPUT_INVALID') => {
  throw new PricingInputValidationError([{ path, code: 'custom' }], code);
};
const ms = instant => Date.parse(instant);
function addSeconds(instant, seconds) {
  const sum = BigInt(ms(instant)) + BigInt(seconds) * 1000n;
  // Numbers here are timestamps, never amounts. The wire timestamp has four-digit years.
  if (sum > 253402300799999n || sum < -62167219200000n) validationFailure(['as_of']);
  return new Date(Number(sum)).toISOString();
}
function policyReasons(input) {
  const { context, policy, batch, as_of: now } = input;
  if (policy.state !== 'approved') return ['POLICY_NOT_APPROVED'];
  const p = policy.value, reasons = [];
  if (now < p.valid_from || now >= p.valid_until || p.approval.approved_at > now) reasons.push('POLICY_NOT_EFFECTIVE');
  const expectedPopulation = context.environment === 'synthetic_test' ? 'synthetic_fixture' : 'marketplace_public_listings';
  const expectedApproval = context.environment === 'synthetic_test' ? 'test_only' : 'backend_product_approved';
  if (p.environment !== context.environment || context.source_population !== expectedPopulation
    || p.source_population !== expectedPopulation || batch.population !== expectedPopulation
    || p.approval.kind !== expectedApproval) reasons.push('POLICY_ENVIRONMENT_MISMATCH');
  if (p.min_sample_count > 256 || p.min_provider_count > 256) reasons.push('POLICY_EXCEEDS_RESOURCE_LIMIT');
  // Reject unrepresentable duration configuration as programmer input, not fake prices.
  addSeconds(now, p.max_price_age_seconds);
  addSeconds(now, p.evidence_ttl_seconds);
  return reasons;
}
function contextReasons(context, policy) {
  const reasons = [], comparison = context.comparison;
  if (context.categories.length !== 1) reasons.push('AMBIGUOUS_SERVICE_CONTEXT');
  if (comparison === null || comparison.category_id !== context.categories[0].id
    || comparison.binding_kind !== (context.environment === 'synthetic_test' ? 'synthetic_fixture' : 'trusted_structured_selection')) {
    reasons.push('COMPARISON_CONTEXT_UNVERIFIED');
  }
  if (context.geography === null || context.geography.point === null || context.geography.summary.input_precision === null) {
    reasons.push('GEOGRAPHIC_CONTEXT_UNRESOLVED');
  }
  if (comparison && !policy.currencies.some(c => equal(c, comparison.currency))) reasons.push('UNSUPPORTED_CURRENCY');
  if (comparison && !supportedBasis(comparison.basis)) reasons.push('UNSUPPORTED_PRICING_BASIS');
  return reasons;
}
function uniqueCandidates(candidates) {
  const byService = new Map();
  for (const entry of candidates) {
    const id = entry.kind === 'normalized' ? entry.observation.service_id : entry.service_id;
    if (!byService.has(id)) {
      byService.set(id, entry);
      continue;
    }
    const previous = byService.get(id);
    if (previous.kind === 'normalized' && entry.kind === 'normalized') {
      const stripAreas = candidate => ({
        ...candidate.observation,
        coverage: { ...candidate.observation.coverage, matching_area_ids: [] },
      });
      if (!equal(stripAreas(previous), stripAreas(entry))) validationFailure(['batch', 'candidates'], 'PRICING_SOURCE_INVALID');
      const matching = [...new Set([...previous.observation.coverage.matching_area_ids, ...entry.observation.coverage.matching_area_ids])].sort();
      if (matching.length > 256) validationFailure(['batch', 'candidates'], 'PRICING_SOURCE_INVALID');
      byService.set(id, {
        kind: 'normalized', observation: {
          ...previous.observation, coverage: { ...previous.observation.coverage, matching_area_ids: matching },
        },
      });
    } else if (!equal(previous, entry)) {
      validationFailure(['batch', 'candidates'], 'PRICING_SOURCE_INVALID');
    }
  }
  return [...byService.values()].sort((a, b) => {
    const left = a.kind === 'normalized' ? a.observation.service_id : a.service_id;
    const right = b.kind === 'normalized' ? b.observation.service_id : b.service_id;
    return left < right ? -1 : left > right ? 1 : 0;
  });
}
const knownExclusion = new Set([
  'INELIGIBLE_SERVICE', 'INACTIVE_CATEGORY', 'INACTIVE_ACCOUNT', 'MISSING_PROVIDER_ROLE',
  'INELIGIBLE_PROVIDER', 'NONPUBLIC_SOURCE', 'NO_EVIDENCED_COVERAGE', 'MISSING_AREA_COORDINATES',
  'CURRENCY_MISMATCH', 'BASIS_MISMATCH', 'QUANTITY_MISMATCH', 'SCOPE_MISMATCH',
  'INCLUSIONS_MISMATCH', 'ZERO_EXCLUDED_BY_POLICY',
]);
const unknownComparability = new Set([
  'UNKNOWN_CURRENCY', 'UNKNOWN_PRICING_BASIS', 'UNKNOWN_SCOPE', 'UNKNOWN_INCLUSIONS',
]);
function classify(entry, input, policy) {
  if (entry.kind === 'rejected_source') {
    const irrelevant = entry.reasons.some(r => knownExclusion.has(r));
    return {
      accepted: false,
      unresolved: !irrelevant && entry.reasons.some(r => unknownComparability.has(r)),
      provenanceMismatch: entry.reasons.includes('SOURCE_PROVENANCE_UNVERIFIED'),
      freshRelevant: !irrelevant && entry.reasons.includes('UNKNOWN_PRICE_FRESHNESS'),
      missingFreshness: !irrelevant && entry.reasons.includes('UNKNOWN_PRICE_FRESHNESS'),
      geographic: entry.reasons.some(r => ['NO_EVIDENCED_COVERAGE', 'MISSING_AREA_COORDINATES'].includes(r)),
    };
  }
  const o = entry.observation, target = input.context.comparison, e = o.eligibility;
  const provenanceMismatch = o.provenance.population !== input.context.source_population;
  const geographic = !o.coverage.covering_area_found || !o.coverage.coordinates_verified || !o.coverage.matching_area_ids.length;
  const base = { accepted: false, unresolved: false, provenanceMismatch, freshRelevant: false, missingFreshness: false, geographic };
  if (provenanceMismatch || o.category_id !== target.category_id || !e.service_active || !e.category_active
    || !e.account_active || !e.has_provider_role || !e.provider_operational
    || ['rejected', 'suspended'].includes(e.verification_status)
    || (input.context.verified_only && e.verification_status !== 'verified') || geographic) return base;
  // Proven different jobs/currencies/rates do not contaminate the target scope.
  if (o.currency !== null && !equal(o.currency, target.currency)) return base;
  if (o.scope !== null && (o.scope.scope_key !== target.scope.scope_key || o.scope.scope_version !== target.scope.scope_version
    || o.scope.terms_key !== target.scope.terms_key || o.scope.terms_version !== target.scope.terms_version)) return base;
  if (o.scope !== null && !equal(o.scope, target.scope)) return base;
  if (o.basis !== null && !equal(o.basis, target.basis)) return base;
  if (o.currency === null || o.scope === null || o.basis === null || o.provenance.metadata_binding === null) {
    return { ...base, unresolved: true };
  }
  if (o.amount_minor === '0' && policy.zero_price_rule === 'exclude_zero') return base;
  const p = o.provenance;
  const freshBase = { ...base, freshRelevant: true };
  if (p.retrieved_at > input.as_of || p.retrieved_at > input.batch.acquired_at
    || p.source_updated_at > p.retrieved_at || (p.price_verified_at !== null && p.price_verified_at > p.retrieved_at)) return freshBase;
  if (p.price_verified_at === null || p.verified_value_digest === null || p.verified_value_digest !== priceValueDigest(o)) {
    return { ...freshBase, missingFreshness: true };
  }
  if (ms(input.as_of) - ms(p.price_verified_at) >= policy.max_price_age_seconds * 1000) return freshBase;
  return { ...freshBase, accepted: true };
}
function analyzeComparablePrices(rawInput) {
  const input = parseAnalysisInput(rawInput);
  let stage = 'policy', reasons = policyReasons(input), p = input.policy.state === 'approved' ? input.policy.value : null;
  if (!reasons.length) {
    stage = 'context';
    reasons = contextReasons(input.context, p);
  }
  if (reasons.length && input.batch.state !== 'not_requested') validationFailure(['batch', 'state']);
  if (!reasons.length && input.batch.state === 'not_requested') validationFailure(['batch', 'state']);
  if (input.batch.acquired_at !== null && input.batch.acquired_at > input.as_of) validationFailure(['batch', 'acquired_at'], 'PRICING_SOURCE_INVALID');

  const accounting = {
    candidate_count: null, sample_count: null, independent_provider_count: null, excluded_count: null,
    counts_state: 'not_evaluated', cohort_state: 'not_requested', distribution_unit: 'provider_median', geographic_exclusions: null,
  };
  const freshness = { source_read_at: null, oldest_price_verified_at: null, newest_price_verified_at: null };
  const accepted = [];
  let hasGeographicExclusions = false;
  if (!reasons.length) {
    stage = 'cohort';
    freshness.source_read_at = input.batch.acquired_at;
    if (input.batch.state === 'truncated') {
      reasons = ['COHORT_TRUNCATED'];
      accounting.counts_state = 'incomplete';
      accounting.cohort_state = 'truncated';
    } else {
      const entries = uniqueCandidates(input.batch.candidates);
      const classified = entries.map(entry => ({ entry, ...classify(entry, input, p) }));
      accepted.push(...classified.filter(c => c.accepted).map(c => c.entry.observation));
      const providerCount = new Set(accepted.map(o => o.provider_id)).size;
      Object.assign(accounting, {
        candidate_count: entries.length, sample_count: accepted.length, independent_provider_count: providerCount,
        excluded_count: entries.length - accepted.length, counts_state: 'exact', cohort_state: 'complete',
        geographic_exclusions: input.batch.known_geography_exclusions,
      });
      hasGeographicExclusions = classified.some(c => c.geographic);
      if (accepted.length) {
        const verified = accepted.map(o => o.provenance.price_verified_at).sort();
        freshness.oldest_price_verified_at = verified[0];
        freshness.newest_price_verified_at = verified.at(-1);
      }
      if (classified.some(c => c.provenanceMismatch)) reasons.push('SOURCE_PROVENANCE_UNVERIFIED');
      if (classified.some(c => c.unresolved)) reasons.push('UNRESOLVED_COMPARABILITY');
      const relevant = classified.filter(c => c.freshRelevant);
      if (relevant.length && relevant.every(c => c.missingFreshness)) reasons.push('UNKNOWN_PRICE_FRESHNESS');
      if (!accepted.length) reasons.push('NO_COMPARABLE_SAMPLES');
      if (accepted.length < p.min_sample_count) reasons.push('INSUFFICIENT_SAMPLES');
      if (providerCount < p.min_provider_count) reasons.push('INSUFFICIENT_PROVIDERS');
    }
  }

  const status = reasons.length ? 'insufficient_data' : 'ok';
  let statistics = null;
  if (status === 'ok') {
    stage = 'statistics';
    const groups = new Map();
    for (const o of accepted) {
      if (!groups.has(o.provider_id)) groups.set(o.provider_id, []);
      groups.get(o.provider_id).push(rational(BigInt(o.amount_minor)));
    }
    const contributions = [...groups.values()].map(median);
    statistics = {
      median: statisticValue(median(contributions)),
      reference_interval: {
        lower: statisticValue(quantile(contributions, 1n, 4n)),
        upper: statisticValue(quantile(contributions, 3n, 4n)),
        probabilities: ['1/4', '3/4'], interpretation: 'empirical_provider_median_interval',
      },
    };
  }
  const limitations = new Set(REQUIRED_LIMITATIONS);
  if (input.context.geography) limitations.add('COVERAGE_IS_PROVIDER_REPORTED');
  if (input.context.geography?.summary.input_precision === 'area_centre') limitations.add('APPROXIMATE_LOCATION');
  if (hasGeographicExclusions || (accounting.geographic_exclusions || 0) > 0) limitations.add('GEOGRAPHIC_RECORDS_EXCLUDED');
  if ((accounting.excluded_count || 0) > 0) limitations.add('INCOMPARABLE_RECORDS_EXCLUDED');
  if (statistics) limitations.add('DISPLAY_ROUNDED_TO_MINOR_UNIT');
  limitations.add('NO_DEMAND_OR_TIME_ADJUSTMENT');
  if (input.context.source_population === 'synthetic_fixture') limitations.add('SYNTHETIC_DEMONSTRATION_ONLY');

  let expires = addSeconds(input.as_of, status === 'ok' ? 300 : 60);
  const effective = p && input.as_of >= p.valid_from && input.as_of < p.valid_until && p.approval.approved_at <= input.as_of
    && !policyReasons(input).length;
  if (effective) {
    expires = [expires, p.valid_until, addSeconds(input.as_of, p.evidence_ttl_seconds)].sort()[0];
    if (status === 'ok') {
      for (const observation of accepted) {
        expires = [expires, addSeconds(observation.provenance.price_verified_at, p.max_price_age_seconds)].sort()[0];
      }
    }
  }
  const comparison = input.context.comparison;
  const result = {
    schema_version: 'pricing-analysis-result-v1a', algorithm_version: 'provider-balanced-listing-v1',
    median_method: 'exact-middle-v1', quantile_method: 'linear-rank-nminus1-v1', rounding_method: 'minor-half-even-v1',
    policy_version: p?.policy_version ?? null, policy_digest: p?.policy_digest ?? null,
    context: {
      categories: input.context.categories.map(({ id, label }) => ({ id, label })),
      geography: input.context.geography?.summary ?? null,
      comparison: comparison ? { currency: comparison.currency, basis: comparison.basis, scope: comparison.scope } : null,
    },
    status, evaluation_stage: stage,
    data_source: { basis: 'provider_listing', population: input.context.source_population, claim: 'provider_reported_listing_reference' },
    accounting, freshness, statistics,
    reasons: ANALYSIS_REASONS.filter(r => reasons.includes(r)),
    limitations: LIMITATIONS.filter(l => limitations.has(l)),
    computed_at: input.as_of, expires_at: expires,
  };
  return analysisResultSchema.parse(result);
}

module.exports = { analyzeComparablePrices, formatMinor };

