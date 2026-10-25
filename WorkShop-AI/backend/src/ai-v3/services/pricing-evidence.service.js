'use strict';

const {randomUUID}=require('node:crypto');
const {z}=require('zod');
const {analysisInputSchema,instantSchema}=require('../../pricing/schemas');
const {outcomeSchema,receiptSchema,acquisitionSchema,validateAcquisition,queryIdentity,sourceVersion,boundedCall}=require('../../pricing/source-contract');
const {normalizeListingRow}=require('../../pricing/pricing.service');
const {analyzeComparablePrices}=require('../../pricing/analysis');
const {digest,canonicalStringify}=require('../../pricing/primitives');
const {requestHash}=require('../orchestration/conversation-state');
const {hasActiveLocationAuthority}=require('./location-authority.service');
const {TOOL_NAME,TOOL_VERSION,ownerSchema,authoritySchema,manifestSchema,envelopeSchema,storedEventSchema,
  analyticalDigest,PricingEvidenceError,boundedParse}=require('../schemas/pricing-evidence.schema');
const {MANIFEST_VERSION,EVIDENCE_VERSION,SOURCE_BINDING_VERSION,manifestR2Schema,envelopeR2Schema,
  storedEventR2Schema}=require('../schemas/pricing-evidence-r2.schema');
const equal=(a,b)=>canonicalStringify(a)===canonicalStringify(b);
const {EVIDENCE_V3,manifestV3Schema,envelopeV3Schema,storedEventV3Schema}=require('../schemas/pricing-evidence-v3.schema');
const fail=code=>{throw new PricingEvidenceError(code);};
const captureSchema=z.object({capture_version:z.literal('pricing-source-capture-v1'),
  analysis_input:analysisInputSchema,outcome:outcomeSchema,acquisition:acquisitionSchema.nullable()}).strict();
const syntheticLabel=digest({version:'synthetic-fixture-label-only-v1',population:'synthetic_fixture'});
function sourceLeaf(candidate){
  const c=candidate.kind==='normalized'?{...candidate,observation:{...candidate.observation,
    provenance:{...candidate.observation.provenance,retrieved_at:null}}}:candidate;
  return {service_id:candidate.kind==='normalized'?candidate.observation.service_id:candidate.service_id,
    source_leaf_digest:digest({version:'pricing-normalized-source-leaf-v1',candidate:c})};
}
function queryContextHash(authority,args){
  const s=authority.owner_scope;
  // Exact legacy toolContext/requestHash convention, with separately bound owner.
  return requestHash({conversation_id:s.conversation_id,turn_id:s.turn_id,task_revision:s.task_revision,
    task:authority.state,arguments:args});
}
function validateAuthority(raw,scope,now){
  const a=authoritySchema.parse(raw),s=ownerSchema.parse(scope),state=a.state,g=a.context.geography;
  if(!equal(a.owner_scope,s)||!hasActiveLocationAuthority(state)||g!==null&&state.location_ref!==g.location_ref
    ||g?.point&&(Number(g.point.latitude)!==state.metadata.location.latitude||Number(g.point.longitude)!==state.metadata.location.longitude)
    ||!equal([...state.category_ids].sort(),a.context.categories.map(c=>c.id).sort())
    ||state.verified_only!==a.context.verified_only||now>=a.deadline_at)fail('PRICING_AUTHORITY_INVALID');
  return a;
}
function verifyCapturedSource(raw,authority){
  if(raw?.acquisition?.rows?.length>257||raw?.analysis_input?.batch?.candidates?.length>256
    ||raw?.acquisition?.rows?.some(row=>row?.areas?.length>257))fail('PRICING_RESOURCE_LIMIT');
  const capture=captureSchema.parse(raw),input=capture.analysis_input,{batch,context,policy,as_of}=input;
  if(capture.outcome.kind!=='analysis')fail('PRICING_ANALYSIS_REQUIRED');
  if(!equal(context,authority.context)||!equal(policy,authority.policy))fail('PRICING_CONTEXT_MISMATCH');
  const result=analyzeComparablePrices(input);
  if(!equal(result,capture.outcome.result))fail('PRICING_RESULT_MISMATCH');
  let rows=[];
  if(batch.state==='not_requested'){
    if(capture.acquisition!==null)fail('PRICING_SOURCE_MISMATCH');
  }else{
    const kind=context.environment==='synthetic_test'?'offline_synthetic_fixture':'marketplace_schema';
    rows=validateAcquisition(capture.acquisition,context,kind);
    if(batch.query_identity!==queryIdentity(context,policy)||batch.has_more!==(rows.length===257)
      ||batch.state!==(rows.length===257?'truncated':'complete')||batch.candidates.length!==Math.min(rows.length,256)
      ||batch.known_geography_exclusions!==null
      ||batch.snapshot_digest!==digest({version:'pricing-source-snapshot-v1',rows:rows.map(sourceVersion),has_more:rows.length===257}))fail('PRICING_SOURCE_MISMATCH');
    for(const row of rows){
      const ceiling=batch.acquired_at.slice(0,23)+'000Z';
      if(['service_revision','category_revision','provider_revision','account_revision'].some(key=>row[key]>ceiling)
        ||row.areas.some(area=>area.created_at>ceiling||area.location_revision>ceiling))fail('PRICING_SOURCE_FUTURE');
    }
    for(let i=0;i<batch.candidates.length;i++){
      const candidate=batch.candidates[i],o=candidate.kind==='normalized'?candidate.observation:null;
      if(o&&(o.provenance.source_updated_at>batch.acquired_at||o.provenance.retrieved_at!==batch.acquired_at
        ||o.provenance.price_verified_at!==null&&o.provenance.price_verified_at>batch.acquired_at))fail('PRICING_SOURCE_FUTURE');
      const metadata=o&&context.environment==='synthetic_test'?{population:'synthetic_fixture',
        source_record_version:o.provenance.source_record_version,basis:o.basis,scope:o.scope,
        metadata_binding:o.provenance.metadata_binding,price_verified_at:o.provenance.price_verified_at,
        verified_value_digest:o.provenance.verified_value_digest}:null;
      if(!equal(candidate,normalizeListingRow(rows[i],context,policy,batch.acquired_at,metadata)))fail('PRICING_SOURCE_MISMATCH');
    }
  }
  const leaves=batch.candidates.map(sourceLeaf),attestation=batch.state!=='not_requested'&&context.environment==='synthetic_test'?syntheticLabel:null;
  const receipt={receipt_version:'pricing-acquisition-receipt-v1',
    kind:batch.state==='not_requested'?'assessment_only':batch.has_more?'truncated_prefix':'complete_cohort',
    context_snapshot:context,policy_snapshot:policy,query_version:'public-listing-cohort-v1',query_identity:batch.query_identity,
    source_acquired_at:batch.acquired_at,source_snapshot_digest:batch.snapshot_digest,leaves,
    membership_digest:batch.state==='not_requested'?null:digest({leaves,has_more:batch.has_more,source_population_attestation:attestation}),
    source_population_attestation:attestation,assessment_stage:result.evaluation_stage,has_more:batch.has_more};
  if(!equal(receipt,capture.outcome.private_manifest))fail('PRICING_RECEIPT_MISMATCH');
  if(batch.acquired_at!==null&&batch.acquired_at>as_of)fail('PRICING_SOURCE_FUTURE');
  return {receipt,result};
}
function convertVerifiedReceipt(receipt){
  receipt=boundedParse(receiptSchema,receipt,48000);
  if(receipt.kind!=='assessment_only'&&receipt.context_snapshot.environment!=='synthetic_test'){
    // Phase 1 complete_cohort requires non-null genuine population attestation.
    // Slice B deliberately has none; no new manifest variant is invented here.
    fail('PRICING_MANIFEST_UNSUPPORTED');
  }
  if(receipt.kind!=='assessment_only'&&receipt.source_population_attestation!==syntheticLabel)fail('PRICING_ATTESTATION_UNSUPPORTED');
  const {receipt_version,source_snapshot_digest,...shared}=receipt;
  return boundedParse(manifestSchema,{manifest_version:'pricing-provenance-manifest-v1a',...shared},48000);
}
// Private converter: only the independently loaded, reconstructed original
// capture reaches this path. No exported raw-receipt r2 minting API or state flag.
function convertCapturedReceiptR2({receipt,result}){
  receipt=boundedParse(receiptSchema,receipt,48000);
  const c=receipt.context_snapshot;
  const state=receipt.kind==='assessment_only'?'not_acquired':c.environment==='synthetic_test'
    &&c.source_population==='synthetic_fixture'?'synthetic_fixture':'production_unverified';
  if(state==='production_unverified'&&(receipt.kind!=='complete_cohort'||result.status!=='insufficient_data'
    ||result.statistics!==null||!result.reasons.includes('SOURCE_PROVENANCE_UNVERIFIED')))fail('PRICING_MANIFEST_UNSUPPORTED');
  return boundedParse(manifestR2Schema,{...receipt,manifest_version:MANIFEST_VERSION,
    receipt_digest:digest(receipt),population_provenance_state:state},48000);
}
function expectedEnvelope(event,authority,verified,id,r2=false,r3=false){
  const {receipt,result}=verified,manifest=r3?manifestV3Schema.parse({...receipt,
    manifest_version:'pricing-provenance-manifest-v3',receipt_digest:digest(receipt),
    configuration:verified.configuration,configuration_digest:verified.configuration_digest,
    declaration_digest:verified.declaration_digest,population_provenance_state:verified.population})
    :r2?convertCapturedReceiptR2(verified):convertVerifiedReceipt(receipt);
  const evidence={id,kind:'pricing_aggregate',evidence_version:r2?EVIDENCE_VERSION:'pricing-aggregate-evidence-v1a',tool_event_id:event.id,
    tool_name:TOOL_NAME,tool_version:TOOL_VERSION,owner_scope:authority.owner_scope,
    location_authority_revision:authority.state.metadata.location_authority.revision,
    query_context_hash:queryContextHash(authority,event.arguments),analysis_context_hash:authority.context.context_hash,
    algorithm_version:result.algorithm_version,policy_version:result.policy_version,policy_digest:result.policy_digest,
    outcome:result.status,result_digest:digest(result),analytical_digest:analyticalDigest(result),manifest_digest:digest(manifest),manifest,
    source_binding_version:r2?SOURCE_BINDING_VERSION:'pricing-acquisition-to-manifest-v1',source_snapshot_digest:receipt.source_snapshot_digest,
    ...(r2&&!r3?{population_provenance_state:manifest.population_provenance_state}:{}),
    observed_at:result.computed_at,expires_at:result.expires_at};
  if(r3){evidence.evidence_version=EVIDENCE_V3;evidence.source_binding_version='pricing-acquisition-to-manifest-v3';}
  return boundedParse(r3?envelopeV3Schema:r2?envelopeR2Schema:envelopeSchema,{tool_event_id:event.id,tool_name:TOOL_NAME,tool_version:TOOL_VERSION,status:'ok',
    task_revision:authority.owner_scope.task_revision,observed_at:result.computed_at,expires_at:result.expires_at,
    data:{schema_version:'pricing-tool-data-v1a',insight_ref:id,result},evidence:[evidence],error:null},60000);
}
function verifyEventIdentity(event,scope){
  if(event.conversation_id!==scope.conversation_id||event.turn_id!==scope.turn_id
    ||event.arguments.task_revision!==event.task_revision)fail('PRICING_EVENT_MISMATCH');
  if(event.result&&(event.result.tool_event_id!==event.id||event.result.task_revision!==event.task_revision
    ||event.result.evidence[0].owner_scope.user_id!==scope.user_id
    ||event.result.evidence[0].owner_scope.conversation_id!==scope.conversation_id
    ||event.result.evidence[0].owner_scope.turn_id!==scope.turn_id))fail('PRICING_EVENT_MISMATCH');
}
// Offline-only factory. All authority, event and original-capture loaders are
// backend-owned dependencies. No caller/model can submit a raw evidence object.
// sourceCapture.load returns the ORIGINAL bounded acquisition/input, not a fresh
// DB query. Verifying that original artifact is not D2 final re-grounding.
function createEvidenceService({mode='production',clock,authorityProvider,eventRepository,sourceCapture,sourceAdapter,ids=randomUUID}={},r2=false,r3=false){
  const enabled=mode==='offline_mock';
  if(enabled&&[clock,authorityProvider?.resolve,eventRepository?.get,sourceCapture?.load,ids].some(f=>typeof f!=='function'))throw new TypeError('Trusted offline evidence dependencies required.');
  async function load(eventId,scope,client){
    if(!enabled)fail('PRICING_EVIDENCE_DISABLED');
    scope=ownerSchema.parse(scope);z.string().uuid().parse(eventId);
    const start=instantSchema.parse(clock());
    const lookupDeadline=new Date(Date.parse(start)+5000).toISOString();
    const raw=await boundedCall(()=>authorityProvider.resolve(scope,client),{clock,deadline_at:lookupDeadline});
    const now=instantSchema.parse(clock()),authority=validateAuthority(raw,scope,now);
    const runtime={clock,deadline_at:authority.deadline_at};
    const schema=r3?z.union([storedEventSchema,storedEventR2Schema,storedEventV3Schema]):r2?z.union([storedEventSchema,storedEventR2Schema]):storedEventSchema;
    const event=boundedParse(schema,await boundedCall(()=>eventRepository.get(eventId,client),runtime),65536);
    if(event.id!==eventId)fail('PRICING_EVENT_MISMATCH');
    verifyEventIdentity(event,scope);
    return {event,authority,runtime,now};
  }
  async function source(event,authority,runtime,client){
    const capture=await boundedCall(()=>sourceCapture.load(event,client),runtime);
    if(capture.capture_version==='pricing-source-capture-v3'){
      if(!r3||sourceAdapter?.evidenceVersion!=='r3')fail('PRICING_MANIFEST_UNSUPPORTED');
      const verified=sourceAdapter.verify(capture,authority);
      await boundedCall(()=>sourceAdapter.revalidateConfiguration(authority.owner_scope,client,verified.configuration_digest),runtime);
      return {...verified,configuration:capture.configuration};
    }
    return verifyCapturedSource(capture,authority);
  }
  return Object.freeze({
    async create(eventId,scope,client){
      try{
        const {event,authority,runtime}=await load(eventId,scope,client);
        if(event.status!=='processing'||event.result!==null||event.task_revision!==scope.task_revision
          ||event.arguments.analysis_context_hash!==authority.context.context_hash)fail('PRICING_EVENT_MISMATCH');
        const verified=await source(event,authority,runtime,client);
        const envelope=expectedEnvelope(event,authority,verified,ids(),r2,r3);
        if(envelope.observed_at>clock()||envelope.expires_at<=clock())fail('PRICING_EVIDENCE_EXPIRED');
        return envelope; // Caller may persist only through a separately validated Pricing event adapter.
      }catch(error){if(error instanceof PricingEvidenceError)throw error;throw new PricingEvidenceError();}
    },
    async verifyEvent(eventId,scope,client){
      try{
        const {event,authority,runtime,now}=await load(eventId,scope,client);
        if(event.status!=='completed'){
          if(event.result!==null)fail('PRICING_EVENT_MISMATCH');
          return {kind:'not_completed'};
        }
        if(event.result===null||event.task_revision>scope.task_revision)fail('PRICING_EVENT_MISMATCH');
        const envelope=event.result;
        if(envelope.observed_at>now)fail('PRICING_SOURCE_FUTURE');
        if(event.task_revision<scope.task_revision||envelope.expires_at<=now)return {kind:'historical',
          summary:{historical:true,authoritative:false,outcome:envelope.data.result.status,
            computed_at:envelope.observed_at,expires_at:envelope.expires_at}};
        if(event.arguments.analysis_context_hash!==authority.context.context_hash
          ||envelope.evidence[0].query_context_hash!==queryContextHash(authority,event.arguments))fail('PRICING_CONTEXT_MISMATCH');
        const amended=envelope.evidence[0].evidence_version===EVIDENCE_VERSION;
        const v3=envelope.evidence[0].evidence_version===EVIDENCE_V3;
        const expected=expectedEnvelope(event,authority,await source(event,authority,runtime,client),envelope.data.insight_ref,amended,v3);
        if(!equal(envelope,expected))fail('PRICING_EVIDENCE_MISMATCH');
        if(envelope.expires_at<=clock())fail('PRICING_EVIDENCE_EXPIRED');
        return {kind:'current',envelope};
      }catch(error){if(error instanceof PricingEvidenceError)throw error;throw new PricingEvidenceError();}
    },
  });
}
// Version choice is Backend composition, never a model/client provenance input.
function createPricingEvidenceService(options){return createEvidenceService(options);}
function createPricingEvidenceR2Service(options){return createEvidenceService(options,true);}
function createPricingEvidenceV3Service(options){return createEvidenceService(options,true,true);}
module.exports={createPricingEvidenceService,createPricingEvidenceR2Service,createPricingEvidenceV3Service,verifyCapturedSource,convertVerifiedReceipt,queryContextHash,sourceLeaf};
