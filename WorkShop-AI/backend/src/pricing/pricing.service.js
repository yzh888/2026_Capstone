'use strict';

const { analyzeComparablePrices } = require('./analysis');
const { contextSchema, policySlotSchema, instantSchema, minorSchema, candidateSchema,
  supportedBasis, OBSERVATION_REASONS } = require('./schemas');
const { digest, canonicalStringify } = require('./primitives');
const { bindingSchema, syntheticMetadataSchema, outcomeSchema, QUERY_VERSION, queryIdentity,
  sourceVersion, validateAcquisition, PricingSourceError, boundedCall } = require('./source-contract');

const equal = (a,b) => canonicalStringify(a) === canonicalStringify(b);
function emptyBatch(population) {
  return {batch_version:'pricing-cohort-v1a',state:'not_requested',acquired_at:null,population,
    query_identity:null,candidates:[],has_more:false,known_geography_exclusions:null,snapshot_digest:null};
}
// Admission only, no numerical/reason generation. The analyzer remains the
// authoritative evaluator of stages and results. Tests cover gate parity.
function canAcquire(context, policy, now) {
  if (policy.state !== 'approved') return false;
  const p=policy.value, synthetic=context.environment==='synthetic_test';
  if (now<p.valid_from || now>=p.valid_until || p.approval.approved_at>now
    || p.environment!==context.environment || p.source_population!==context.source_population
    || p.approval.kind!==(synthetic?'test_only':'backend_product_approved')
    || p.min_sample_count>256 || p.min_provider_count>256) return false;
  const c=context.comparison;
  return context.categories.length===1 && c!==null && c.category_id===context.categories[0].id
    && c.binding_kind===(synthetic?'synthetic_fixture':'trusted_structured_selection')
    && context.geography?.point!=null && context.geography.summary.input_precision!==null
    && p.currencies.some(currency=>equal(currency,c.currency)) && supportedBasis(c.basis);
}
function normalizeListingRow(row, context, policy, acquiredAt, syntheticMetadata=null) {
  const version=sourceVersion(row), production=context.environment==='production';
  const currency=policy.value.currencies.find(c=>c.code===row.currency) ?? null;
  const reasons=[];
  if (!minorSchema.safeParse(row.price_minor).success) reasons.push('INVALID_AMOUNT');
  if (row.service_updated_at>acquiredAt) reasons.push('FUTURE_SOURCE_TIMESTAMP');
  if (production) reasons.push('UNKNOWN_PRICING_BASIS','UNKNOWN_SCOPE','UNKNOWN_PRICE_FRESHNESS','SOURCE_PROVENANCE_UNVERIFIED');
  if (currency===null) reasons.push('UNKNOWN_CURRENCY');
  if (reasons.length) return candidateSchema.parse({kind:'rejected_source',service_id:row.service_id,
    provider_id:row.provider_id,source_record_version:version,
    reasons:OBSERVATION_REASONS.filter(r=>reasons.includes(r))});
  let metadata=null;
  if (syntheticMetadata!==null) {
    if (production) throw new PricingSourceError('PRICING_SOURCE_INVALID');
    metadata=syntheticMetadataSchema.parse(syntheticMetadata);
    if (metadata.source_record_version!==version) throw new PricingSourceError('PRICING_SOURCE_INVALID');
  }
  return candidateSchema.parse({kind:'normalized',observation:{
    observation_version:'pricing-observation-v1a',service_id:row.service_id,provider_id:row.provider_id,
    category_id:row.category_id,amount_minor:row.price_minor,currency,
    basis:metadata?.basis??null,scope:metadata?.scope??null,
    eligibility:{service_active:row.service_active,category_active:row.category_active,
      account_active:row.account_active,has_provider_role:row.has_provider_role,
      provider_operational:row.provider_operational,verification_status:row.verification_status},
    coverage:{matching_area_ids:row.areas.filter(a=>a.covered).map(a=>a.id).sort(),
      covering_area_found:true,coordinates_verified:true,
      source_versions_digest:digest({version:'published-areas-v1',areas:row.areas})},
    provenance:{basis:'provider_listing',population:context.source_population,source_record_version:version,
      metadata_binding:metadata?.metadata_binding??null,source_updated_at:row.service_updated_at,
      retrieved_at:acquiredAt,price_verified_at:metadata?.price_verified_at??null,
      verified_value_digest:metadata?.verified_value_digest??null},
  }});
}
function receipt(context,policy,batch,result) {
  const leaves=batch.candidates.map(c=>({service_id:c.kind==='normalized'?c.observation.service_id:c.service_id,
    source_leaf_digest:digest({version:'pricing-normalized-source-leaf-v1',candidate:c.kind==='normalized'
      ? {...c,observation:{...c.observation,provenance:{...c.observation.provenance,retrieved_at:null}}}:c})}));
  const attestation=context.environment==='synthetic_test' && batch.state!=='not_requested'
    ? digest({version:'synthetic-fixture-label-only-v1',population:'synthetic_fixture'}) : null;
  const value={receipt_version:'pricing-acquisition-receipt-v1',
    kind:batch.state==='not_requested'?'assessment_only':batch.has_more?'truncated_prefix':'complete_cohort',
    context_snapshot:context,policy_snapshot:policy,query_version:QUERY_VERSION,query_identity:batch.query_identity,
    source_acquired_at:batch.acquired_at,source_snapshot_digest:batch.snapshot_digest,
    leaves,membership_digest:batch.state==='not_requested'?null
      :digest({leaves,has_more:batch.has_more,source_population_attestation:attestation}),
    source_population_attestation:attestation,assessment_stage:result.evaluation_stage,has_more:batch.has_more};
  if (Buffer.byteLength(canonicalStringify(value),'utf8')>48000) throw new PricingSourceError('PRICING_RESOURCE_LIMIT');
  return value;
}

// Dependencies must be backend-owned composition objects. lookup resolves an
// immutable approved registry version; resolve rechecks category/location/scope
// authority for the opaque internal binding. Hashes never authenticate either.
// No defaults invent production approvals, price ages or comparison metadata.
function createPricingService({environment,clock,contextProvider,policyRegistry,repository,syntheticMetadataProvider}) {
  if (!['production','synthetic_test'].includes(environment) || typeof clock!=='function'
    || typeof contextProvider?.resolve!=='function' || typeof policyRegistry?.lookup!=='function'
    || typeof repository?.readCohort!=='function'
    || repository.sourceKind!==(environment==='production'?'marketplace_schema':'offline_synthetic_fixture')
    || environment==='production' && syntheticMetadataProvider!==undefined
    || syntheticMetadataProvider!==undefined && typeof syntheticMetadataProvider.resolve!=='function') {
    throw new TypeError('Trusted matching pricing dependencies required.');
  }
  return Object.freeze({
    async analyze(binding,client,runtime) {
      let asOf=instantSchema.parse(clock());
      try {
        binding=bindingSchema.parse(binding);
        instantSchema.parse(runtime.deadline_at);
        const bound={...runtime,clock};
        const context=contextSchema.parse(await boundedCall(()=>contextProvider.resolve(binding,runtime),bound));
        if (context.environment!==environment || context.source_population!==(environment==='production'
          ?'marketplace_public_listings':'synthetic_fixture')) throw new PricingSourceError('PRICING_SOURCE_INVALID');
        const policy=policySlotSchema.parse(await boundedCall(()=>policyRegistry.lookup({context,as_of:asOf},runtime),bound));
        asOf=instantSchema.parse(clock());
        let batch=emptyBatch(context.source_population);
        // Detect invalid duration configuration before authorizing a source read.
        if (policy.state==='approved' && [policy.value.max_price_age_seconds,policy.value.evidence_ttl_seconds]
          .some(s=>BigInt(Date.parse(asOf))+BigInt(s)*1000n>253402300799999n)) throw new PricingSourceError('PRICING_SOURCE_INVALID');
        if (canAcquire(context,policy,asOf)) {
          const raw=await boundedCall(()=>repository.readCohort({context,policy},client,runtime),bound);
          const rows=validateAcquisition(raw,context,repository.sourceKind);
          asOf=instantSchema.parse(clock());
          const candidates=[];
          for (const row of rows.slice(0,256)) {
            const metadata=syntheticMetadataProvider ? await boundedCall(()=>syntheticMetadataProvider.resolve(
              {row,source_record_version:sourceVersion(row),as_of:asOf},runtime),bound) : null;
            candidates.push(normalizeListingRow(row,context,policy,asOf,metadata));
          }
          batch={batch_version:'pricing-cohort-v1a',state:rows.length===257?'truncated':'complete',
            acquired_at:asOf,population:context.source_population,query_identity:queryIdentity(context,policy),candidates,
            has_more:rows.length===257,known_geography_exclusions:null,
            snapshot_digest:digest({version:'pricing-source-snapshot-v1',rows:rows.map(sourceVersion),has_more:rows.length===257})};
        }
        asOf=instantSchema.parse(clock());
        if (runtime.signal?.aborted || asOf>=runtime.deadline_at) throw new PricingSourceError('PRICING_TIMEOUT');
        const result=analyzeComparablePrices({schema_version:'pricing-analysis-input-v1a',context,policy,batch,as_of:asOf});
        return outcomeSchema.parse({kind:'analysis',result,private_manifest:receipt(context,policy,batch,result)});
      } catch (error) {
        const codes=['PRICING_SOURCE_UNAVAILABLE','PRICING_SOURCE_INVALID','PRICING_RESOURCE_LIMIT','PRICING_TIMEOUT'];
        const code=error instanceof PricingSourceError && codes.includes(error.code)?error.code
          : error?.name==='ZodError' || error?.name==='PricingInputValidationError' ? 'PRICING_SOURCE_INVALID':'PRICING_SOURCE_UNAVAILABLE';
        return outcomeSchema.parse({kind:'unavailable',result:{schema_version:'pricing-service-unavailable-v1a',status:'unavailable',
          code,retryable_in_turn:false,computed_at:asOf,statistics:null,accounting:null,evidence_ref:null}});
      }
    },
  });
}
module.exports={createPricingService,normalizeListingRow,canAcquire};
