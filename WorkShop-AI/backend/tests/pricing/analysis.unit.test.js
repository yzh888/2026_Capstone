'use strict';

const { analyzeComparablePrices, formatMinor } = require('../../src/pricing/analysis');
const {
  rational, median, quantile, roundHalfEven, serializeRational, canonicalStringify, digest,
} = require('../../src/pricing/primitives');
const { PricingInputValidationError, analysisResultSchema } = require('../../src/pricing/schemas');
const { fixture, clone, uuid, seal, attest, base, noBatch, withGroups, deepFreeze } = require('./helpers');
const exact = v => serializeRational(v);
const amounts = values => values.map(v => rational(BigInt(v)));
function insufficient(input, stage, ...reasons) {
  const result = analyzeComparablePrices(input);
  expect(result.status).toBe('insufficient_data');
  expect(result.evaluation_stage).toBe(stage);
  expect(result.statistics).toBeNull();
  expect(result.reasons).toEqual(expect.arrayContaining(reasons));
  expect(analysisResultSchema.safeParse(result).success).toBe(true);
  return result;
}

describe('A02-A04: approved exact provider-balanced mathematics', () => {
  test('approved three-provider fixture and explicit synthetic output', () => {
    const result = analyzeComparablePrices(base());
    expect(result.status).toBe('ok');
    expect(result.statistics.median.rounded_minor).toBe('200');
    expect(result.statistics.reference_interval.lower.rounded_minor).toBe('150');
    expect(result.statistics.reference_interval.upper.rounded_minor).toBe('250');
    expect(result.accounting.sample_count).toBe(3);
    expect(result.accounting.independent_provider_count).toBe(3);
    expect(result.data_source).toEqual({
      basis: 'provider_listing', population: 'synthetic_fixture', claim: 'provider_reported_listing_reference',
    });
    expect(result.limitations).toContain('SYNTHETIC_DEMONSTRATION_ONLY');
    expect(result.computed_at).toBe(fixture.input.as_of);
    expect(result.expires_at).toBe('2026-10-20T00:05:00.000Z');
  });
  test('approved four-provider vector counts services independently of provider contributions', () => {
    const vector = fixture.vectors[0], result = analyzeComparablePrices(withGroups(vector.providers));
    expect(result.statistics.median.rounded_minor).toBe(vector.expected.median);
    expect(result.statistics.reference_interval.lower.rounded_minor).toBe(vector.expected.q1);
    expect(result.statistics.reference_interval.upper.rounded_minor).toBe(vector.expected.q3);
    expect(result.accounting.sample_count).toBe(6);
    expect(result.accounting.independent_provider_count).toBe(4);
  });
  test.each(fixture.vectors.slice(1).map(v => [v.name, v]))('%s kernel', (_name, vector) => {
    const values = amounts(vector.values), result = median(values);
    expect(exact(result)).toEqual(vector.expected.median);
    expect(roundHalfEven(result).toString()).toBe(vector.expected.rounded_median);
    if (vector.expected.q1) {
      expect(exact(quantile(values, 1n, 4n))).toEqual(vector.expected.q1);
      expect(exact(quantile(values, 3n, 4n))).toEqual(vector.expected.q3);
    }
  });
  test('many cheap listings from one profile do not outweigh other providers', () => {
    const result = analyzeComparablePrices(withGroups([['1','1','1','1','1'],['100'],['200']]));
    expect(result.statistics.median.rounded_minor).toBe('100');
    expect(result.statistics.median.rounded_minor).not.toBe('1');
  });
  test('fractional provider contributions are never rounded before interpolation', () => {
    const result = analyzeComparablePrices(withGroups([['0','1'],['1','2'],['2','3'],['3','4']]));
    expect(result.statistics.median.exact_minor).toEqual({ numerator:'2', denominator:'1' });
    expect(result.statistics.reference_interval.lower.exact_minor).toEqual({ numerator:'5', denominator:'4' });
    expect(result.statistics.reference_interval.upper.exact_minor).toEqual({ numerator:'11', denominator:'4' });
  });
  test('eighth-minor interpolation survives the provider-median step', () => {
    const result = analyzeComparablePrices(withGroups([['0','1'],['2'],['3'],['4']]));
    expect(result.statistics.reference_interval.lower.exact_minor).toEqual({numerator:'13',denominator:'8'});
  });
  test('full analyzer supports PostgreSQL maximum without monetary Number conversion', () => {
    const result = analyzeComparablePrices(withGroups([['9223372036854775806'],['9223372036854775807'],['9223372036854775807']]));
    expect(result.statistics.median.rounded_minor).toBe('9223372036854775807');
    expect(result.statistics.reference_interval.lower.exact_minor).toEqual({numerator:'18446744073709551613',denominator:'2'});
  });
  test.each([[0n,1n,0n],[1n,2n,0n],[3n,2n,2n],[5n,2n,2n],[7n,2n,4n],[9n,8n,1n],[15n,8n,2n]])(
    'half-even %s/%s => %s', (n,d,expected) => expect(roundHalfEven(rational(n,d))).toBe(expected));
  test('zero and singleton arithmetic are defined but do not waive release policy', () => {
    expect(exact(median([rational(0n)]))).toEqual({numerator:'0',denominator:'1'});
    expect(exact(quantile([rational(9n)],3n,4n))).toEqual({numerator:'9',denominator:'1'});
    expect(() => median([])).toThrow(TypeError);
    insufficient(withGroups([['0']]),'cohort','INSUFFICIENT_SAMPLES','INSUFFICIENT_PROVIDERS');
    expect(analyzeComparablePrices(withGroups([['0'],['0'],['0']])).statistics.median.rounded_minor).toBe('0');
  });
  test('deterministic output under permutations, object-key order and duplicate area joins', () => {
    const input=withGroups(fixture.vectors[0].providers), before=canonicalStringify(input);
    const expected=analyzeComparablePrices(deepFreeze(input));
    for(let shift=0;shift<input.batch.candidates.length;shift++){
      const permuted=clone(input);
      permuted.batch.candidates=permuted.batch.candidates.slice(shift).concat(permuted.batch.candidates.slice(0,shift)).reverse();
      expect(analyzeComparablePrices(permuted)).toEqual(expected);
    }
    expect(canonicalStringify(input)).toBe(before);
    expect(JSON.stringify(analyzeComparablePrices(JSON.parse(JSON.stringify(input))))).toBe(JSON.stringify(expected));
  });
});

describe('A05-A07: exact comparability and distinct service/provider handling', () => {
  test.each([['TRY',2,'12345','123.45'],['AUD',2,'1','0.01'],['JPY',0,'12345','12345'],['KWD',3,'12345','12.345'],['TRY',2,'9223372036854775807','92233720368547758.07']])(
    '%s exponent %s formats exact minor string', (_code,e,value,expected) => expect(formatMinor(value,e)).toBe(expected));
  test.each(['TRY','AUD','JPY','KWD'])('analyzer binds approved fixture currency %s without FX', code => {
    const input=base(), currency=clone(input.policy.value.currencies.find(c=>c.code===code));
    input.context.comparison.currency=currency;
    for(const c of input.batch.candidates){c.observation.currency=clone(currency);attest(c.observation);}
    expect(analyzeComparablePrices(seal(input)).status).toBe('ok');
  });
  test.each(['hour','item','square_metre'])('explicit rate quantity for %s remains comparable without rescaling',unit=>{
    const input=base(),basis={price_kind:'rate',unit,quantity:'1.25'};
    input.context.comparison.basis=clone(basis);
    input.batch.candidates.forEach(e=>{e.observation.basis=clone(basis);attest(e.observation);});
    const result=analyzeComparablePrices(seal(input));
    expect(result.status).toBe('ok');expect(result.statistics.median.rounded_minor).toBe('200');
    expect(result.context.comparison.basis.quantity).toBe('1.25');
  });
  test.each([
    ['currency code', o=>{o.currency.code='AUD';}],
    ['currency exponent', o=>{o.currency.fraction_digits=3;}],
    ['currency registry', o=>{o.currency.registry_version='different-v1';}],
    ['unit', o=>{o.basis={price_kind:'rate',unit:'hour',quantity:'1'};}],
    ['quantity', o=>{o.basis.quantity='2';}],
    ['starting price', o=>{o.basis.price_kind='starting';}],
    ['scope', o=>{o.scope.scope_key='synthetic.other-job';}],
    ['scope version', o=>{o.scope.scope_version='other-v2';}],
    ['terms', o=>{o.scope.terms_key='synthetic.other-terms';}],
    ['inclusions', o=>{o.scope.inclusions.materials='included';}],
    ['category', o=>{o.category_id=uuid(2);}],
  ])('%s mismatch is excluded, never pooled', (_name, mutate) => {
    const input=base();mutate(input.batch.candidates[0].observation);
    const result=insufficient(input,'cohort','INSUFFICIENT_SAMPLES');
    expect(result.accounting.sample_count).toBe(2);
  });
  test('known different scope with unknown units is excluded, not treated as target-scope evidence',()=>{
    const input=withGroups([['100'],['200'],['300'],['999']]);
    input.batch.candidates[3].observation.scope.scope_key='synthetic.other';
    input.batch.candidates[3].observation.basis=null;
    const result=analyzeComparablePrices(input);
    expect(result.status).toBe('ok');expect(result.accounting.excluded_count).toBe(1);
  });
  test('identical service and different area joins count once',()=>{
    const input=base(), duplicate=clone(input.batch.candidates[0]);
    duplicate.observation.coverage.matching_area_ids=[uuid(9999)];
    input.batch.candidates.push(duplicate,clone(input.batch.candidates[1]));
    const result=analyzeComparablePrices(input);
    expect(result.accounting.candidate_count).toBe(3);expect(result.accounting.sample_count).toBe(3);
  });
  test.each([
    ['price',o=>{o.amount_minor='999';attest(o);}],
    ['provider',o=>{o.provider_id=uuid(999);}],
    ['source version',o=>{o.provenance.source_record_version=digest('changed');}],
    ['coverage version',o=>{o.coverage.source_versions_digest=digest('changed');}],
  ])('conflicting duplicate %s never arbitrarily wins',(_name,mutate)=>{
    const input=base(),duplicate=clone(input.batch.candidates[0]);mutate(duplicate.observation);input.batch.candidates.push(duplicate);
    try{analyzeComparablePrices(input);throw new Error('Unexpected success');}catch(error){
      expect(error).toBeInstanceOf(PricingInputValidationError);expect(error.code).toBe('PRICING_SOURCE_INVALID');
    }
  });
});

describe('A08-A12: closed release gates and provenance',()=>{
  test.each([
    ['missing',input=>{input.policy={state:'missing'};},'POLICY_NOT_APPROVED'],
    ['unapproved',input=>{input.policy={state:'unapproved',policy_id:'pending'};},'POLICY_NOT_APPROVED'],
    ['expired',input=>{input.policy.value.valid_until=input.as_of;},'POLICY_NOT_EFFECTIVE'],
    ['future policy',input=>{input.policy.value.valid_from='2026-10-21T00:00:00.000Z';},'POLICY_NOT_EFFECTIVE'],
    ['future approval',input=>{input.policy.value.approval.approved_at='2026-10-21T00:00:00.000Z';},'POLICY_NOT_EFFECTIVE'],
    ['wrong environment',input=>{input.policy.value.environment='production';},'POLICY_ENVIRONMENT_MISMATCH'],
    ['wrong approval kind',input=>{input.policy.value.approval.kind='backend_product_approved';},'POLICY_ENVIRONMENT_MISMATCH'],
    ['wrong population',input=>{input.policy.value.source_population='marketplace_public_listings';},'POLICY_ENVIRONMENT_MISMATCH'],
    ['production context with synthetic inputs',input=>{input.context.environment='production';input.context.source_population='marketplace_public_listings';},'POLICY_ENVIRONMENT_MISMATCH'],
    ['too many required services',input=>{input.policy.value.min_sample_count=257;},'POLICY_EXCEEDS_RESOURCE_LIMIT'],
    ['too many required providers',input=>{input.policy.value.min_provider_count=257;},'POLICY_EXCEEDS_RESOURCE_LIMIT'],
  ])('%s policy is unqueried insufficiency',(_name,mutate,reason)=>{
    const input=noBatch(base());mutate(input);
    const result=insufficient(seal(input),'policy',reason);
    expect(result.accounting.candidate_count).toBeNull();expect(Object.values(result.freshness)).toEqual([null,null,null]);
  });
  test.each([
    ['missing comparison',input=>{input.context.comparison=null;},'COMPARISON_CONTEXT_UNVERIFIED'],
    ['multiple categories',input=>{input.context.categories.push({id:uuid(2),label:'Other synthetic job',source_version:digest('other')});},'AMBIGUOUS_SERVICE_CONTEXT'],
    ['wrong selected category',input=>{input.context.comparison.category_id=uuid(9);},'COMPARISON_CONTEXT_UNVERIFIED'],
    ['unknown geographic point',input=>{input.context.geography.point=null;},'GEOGRAPHIC_CONTEXT_UNRESOLVED'],
    ['missing geography',input=>{input.context.geography=null;},'GEOGRAPHIC_CONTEXT_UNRESOLVED'],
    ['missing precision',input=>{input.context.geography.summary.input_precision=null;},'GEOGRAPHIC_CONTEXT_UNRESOLVED'],
    ['unsupported currency',input=>{input.context.comparison.currency.code='ZZZ';},'UNSUPPORTED_CURRENCY'],
    ['incorrect exponent',input=>{input.context.comparison.currency.fraction_digits=3;},'UNSUPPORTED_CURRENCY'],
    ['starting basis',input=>{input.context.comparison.basis.price_kind='starting';},'UNSUPPORTED_PRICING_BASIS'],
    ['fixed hourly combination',input=>{input.context.comparison.basis.unit='hour';},'UNSUPPORTED_PRICING_BASIS'],
    ['unbound synthetic context',input=>{input.context.comparison.binding_kind='trusted_structured_selection';},'COMPARISON_CONTEXT_UNVERIFIED'],
  ])('%s context is unqueried insufficiency',(_name,mutate,reason)=>{
    const input=noBatch(base());mutate(input);
    const result=insufficient(seal(input),'context',reason);
    expect(result.accounting.counts_state).toBe('not_evaluated');
  });
  test.each(['basis','scope','currency'])('unknown %s of a potential match blocks a range',field=>{
    const input=withGroups([['100'],['200'],['300'],['400']]);input.batch.candidates[3].observation[field]=null;
    insufficient(input,'cohort','UNRESOLVED_COMPARABILITY');
  });
  test('unverified metadata binding is not proof of comparable scope',()=>{
    const input=base();input.batch.candidates[0].observation.provenance.metadata_binding=null;
    insufficient(input,'cohort','UNRESOLVED_COMPARABILITY');
  });
  test('unknown inclusion/quantity is explicit unknown scope/basis, not guessed',()=>{
    const input=base();for(const e of input.batch.candidates){e.observation.scope=null;e.observation.basis=null;}
    const result=insufficient(input,'cohort','UNRESOLVED_COMPARABILITY','NO_COMPARABLE_SAMPLES');
    expect(result.statistics).toBeNull();
  });
  test('measured complete-empty differs from unqueried input',()=>{
    const input=base();input.batch.candidates=[];
    const result=insufficient(input,'cohort','NO_COMPARABLE_SAMPLES','INSUFFICIENT_SAMPLES','INSUFFICIENT_PROVIDERS');
    expect(result.accounting.candidate_count).toBe(0);expect(result.accounting.counts_state).toBe('exact');
  });
  test('many services from one provider cannot satisfy provider minimum',()=>{
    const result=insufficient(withGroups([['100','200','300','400']]),'cohort','INSUFFICIENT_PROVIDERS');
    expect(result.accounting.sample_count).toBe(4);expect(result.accounting.independent_provider_count).toBe(1);
  });
  test('truncation with 256 retained distinct services releases no prefix statistics or counts',()=>{
    const input=withGroups(Array.from({length:256},()=>['100']));
    input.batch.state='truncated';input.batch.has_more=true;
    const result=insufficient(input,'cohort','COHORT_TRUNCATED');
    expect(result.accounting.counts_state).toBe('incomplete');expect(result.accounting.sample_count).toBeNull();
  });
  test.each([
    ['inactive service',o=>{o.eligibility.service_active=false;}],
    ['inactive category',o=>{o.eligibility.category_active=false;}],
    ['inactive user',o=>{o.eligibility.account_active=false;}],
    ['no provider role',o=>{o.eligibility.has_provider_role=false;}],
    ['operational suspension',o=>{o.eligibility.provider_operational=false;}],
    ['rejected provider',o=>{o.eligibility.verification_status='rejected';}],
    ['no covering area',o=>{o.coverage.covering_area_found=false;}],
    ['missing area coordinates',o=>{o.coverage.coordinates_verified=false;}],
    ['no evidenced areas',o=>{o.coverage.matching_area_ids=[];}],
  ])('%s is excluded',(_name,mutate)=>{
    const input=base();mutate(input.batch.candidates[0].observation);
    expect(insufficient(input,'cohort','INSUFFICIENT_SAMPLES').accounting.sample_count).toBe(2);
  });
  test('verified-only confirmed context excludes pending profiles',()=>{
    const input=base();input.context.verified_only=true;input.batch.candidates[0].observation.eligibility.verification_status='pending';
    insufficient(seal(input),'cohort','INSUFFICIENT_PROVIDERS');
  });
  test('mixed population cannot produce an ok result or relabel production records as synthetic',()=>{
    const input=withGroups([['100'],['200'],['300'],['400']]);input.batch.candidates[3].observation.provenance.population='marketplace_public_listings';
    const result=insufficient(input,'cohort','SOURCE_PROVENANCE_UNVERIFIED');
    expect(result.data_source.population).toBe('synthetic_fixture');expect(result.limitations).toContain('SYNTHETIC_DEMONSTRATION_ONLY');
  });
  test('explicit zero-price policy excludes known zero without changing it to missing',()=>{
    const input=withGroups([['0'],['1'],['2']]);input.policy.value.zero_price_rule='exclude_zero';
    expect(insufficient(seal(input),'cohort','INSUFFICIENT_SAMPLES').accounting.sample_count).toBe(2);
  });
  test('rejected raw invalid amount is not coerced to zero',()=>{
    const input=base(),o=input.batch.candidates[0].observation;
    input.batch.candidates[0]={kind:'rejected_source',service_id:o.service_id,provider_id:o.provider_id,source_record_version:o.provenance.source_record_version,reasons:['INVALID_AMOUNT']};
    expect(insufficient(input,'cohort','INSUFFICIENT_SAMPLES').accounting.sample_count).toBe(2);
  });
  test.each([
    ['no attestation',o=>{o.provenance.price_verified_at=null;o.provenance.verified_value_digest=null;}],
    ['wrong attested value',o=>{o.provenance.verified_value_digest=digest('wrong-price');}],
    ['source timestamp alone',o=>{o.provenance.price_verified_at=null;o.provenance.source_updated_at=fixture.input.as_of;}],
  ])('%s cannot establish price freshness',(_name,mutate)=>{
    const input=base();input.batch.candidates.forEach(e=>mutate(e.observation));
    insufficient(input,'cohort','UNKNOWN_PRICE_FRESHNESS','NO_COMPARABLE_SAMPLES');
  });
  test.each([
    ['exact age boundary',o=>{o.provenance.price_verified_at='2026-10-19T00:00:00.000Z';}],
    ['older than window',o=>{o.provenance.price_verified_at='2026-10-18T00:00:00.000Z';}],
    ['future retrieval',o=>{o.provenance.retrieved_at='2026-10-20T00:00:01.000Z';}],
    ['future row update',o=>{o.provenance.source_updated_at='2026-10-20T00:00:01.000Z';}],
    ['future verified date',o=>{o.provenance.price_verified_at='2026-10-20T00:00:01.000Z';}],
  ])('%s is not a fresh accepted observation',(_name,mutate)=>{
    const input=base();input.batch.candidates.forEach(e=>mutate(e.observation));
    expect(insufficient(input,'cohort','NO_COMPARABLE_SAMPLES').accounting.sample_count).toBe(0);
  });
  test('expiry cannot outlive the earliest accepted price-freshness bound',()=>{
    const input=base();input.batch.candidates.forEach(e=>{e.observation.provenance.price_verified_at='2026-10-19T00:00:01.000Z';});
    expect(analyzeComparablePrices(input).expires_at).toBe('2026-10-20T00:00:01.000Z');
  });
  test('policy validity and TTL can shorten expiry',()=>{
    const input=base();input.policy.value.valid_until='2026-10-20T00:00:02.000Z';input.policy.value.evidence_ttl_seconds=1;
    expect(analyzeComparablePrices(seal(input)).expires_at).toBe('2026-10-20T00:00:01.000Z');
  });
  test('expired policy negative assessment has its own future technical expiry',()=>{
    const input=noBatch(base());input.policy.value.valid_until=input.as_of;
    expect(insufficient(seal(input),'policy','POLICY_NOT_EFFECTIVE').expires_at).toBe('2026-10-20T00:01:00.000Z');
  });
  test('input order does not affect fixed reason ordering or negative output',()=>{
    const input=base();input.batch.candidates.forEach(e=>{e.observation.basis=null;});
    const result=insufficient(input,'cohort','UNRESOLVED_COMPARABILITY','NO_COMPARABLE_SAMPLES');
    input.batch.candidates.reverse();expect(analyzeComparablePrices(input)).toEqual(result);
    expect(result.reasons).toEqual(['UNRESOLVED_COMPARABILITY','NO_COMPARABLE_SAMPLES','INSUFFICIENT_SAMPLES','INSUFFICIENT_PROVIDERS']);
  });
  test('query-state mismatch is programmer input, not a fabricated empty cohort',()=>{
    const input=base();input.policy={state:'missing'};
    expect(()=>analyzeComparablePrices(input)).toThrow(PricingInputValidationError);
    expect(()=>analyzeComparablePrices(noBatch(base()))).toThrow(PricingInputValidationError);
  });
});

