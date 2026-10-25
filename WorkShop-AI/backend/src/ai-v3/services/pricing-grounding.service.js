'use strict';
const {z}=require('zod');
const {createPricingService}=require('../../pricing/pricing.service');
const {createPricingRepository}=require('../../pricing/pricing.repository');
const {receiptSchema,boundedCall}=require('../../pricing/source-contract');
const {instantSchema}=require('../../pricing/schemas');
const {digest,canonicalStringify}=require('../../pricing/primitives');
const {createPricingEvidenceR2Service,createPricingEvidenceV3Service}=require('./pricing-evidence.service');
const {ownerSchema,authoritySchema,analyticalDigest,PricingEvidenceError,boundedParse}=require('../schemas/pricing-evidence.schema');
const {pricingDecisionSchema,verifiedPricingSchema}=require('../schemas/pricing-decision.schema');
const {requireRetrievalState}=require('./eligibility.service');
const {validateNeedReferences}=require('./need-provenance');
const {sameTaskState}=require('./pricing-task-state');
const same=(a,b)=>canonicalStringify(a)===canonicalStringify(b);
const fail=code=>{throw new PricingEvidenceError(code||'PRICING_GROUNDING_FAILED');};
const issued=new WeakMap();
function freeze(value){if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}return value;}
function receiptOf(e){
  const {manifest_version,population_provenance_state,receipt_digest,configuration,configuration_digest,declaration_digest,...fields}=e.manifest;
  return receiptSchema.parse({receipt_version:'pricing-acquisition-receipt-v1',source_snapshot_digest:e.source_snapshot_digest,...fields});
}
function sourceCommitment(receipt){const {source_acquired_at,...rest}=receipt;return digest(rest);}
// Only this module can issue a renderable result. Serialization/cloning cannot
// preserve this process-local, same-client authority. No token grants DB access.
function readVerifiedPricing(ticket,scope,client,now){
  const proof=issued.get(ticket);
  if(!proof||proof.client!==client||!same(ownerSchema.parse(scope),ticket.owner_scope))fail();
  now=instantSchema.parse(now);
  if(proof.signal?.aborted||now>=proof.deadline_at)fail('PRICING_TIMEOUT');
  if(now<ticket.validated_at||now>=ticket.result.expires_at||now>=proof.freshExpiry)fail('PRICING_EVIDENCE_EXPIRED');
  return ticket;
}
function createPricingGroundingService(options={}){
  const {mode='production',clock,authorityProvider,eventRepository,sourceCapture,turnRepository,catalog,
    syntheticRepository,syntheticMetadataProvider}=options;
  const enabled=mode==='offline_mock';
  if(enabled&&[clock,authorityProvider?.resolve,eventRepository?.get,eventRepository?.findInsightEvent,
    sourceCapture?.load,turnRepository?.scope,catalog?.activeCategories].some(v=>typeof v!=='function'))throw new TypeError('Trusted offline grounding dependencies required.');
  const evidence=enabled?(options.sourceAdapter?createPricingEvidenceV3Service:createPricingEvidenceR2Service)(options):null;
  return Object.freeze({async validate(input,scopeInput,client,runtime){
    if(!enabled)fail('PRICING_EVIDENCE_DISABLED');
    try{
      const decision=pricingDecisionSchema.parse(input),scope=ownerSchema.parse(scopeInput);
      if(!client||typeof client.query!=='function')fail();
      const requested=instantSchema.parse(runtime.deadline_at),signal=runtime.signal;
      let deadline_at=requested;
      const run=operation=>boundedCall(operation,{clock,deadline_at,signal});
      async function current(){
        const turn=await run(()=>turnRepository.scope(scope,client,true));
        if(turn?.id!==scope.turn_id||turn.conversation_id!==scope.conversation_id||turn.role!=='user'
          ||turn.processing_status!=='processing')fail();
        deadline_at=[deadline_at,instantSchema.parse(turn.execution_metadata.deadline_at)].sort()[0];
        const a=authoritySchema.parse(await run(()=>authorityProvider.resolve(scope,client,{deadline_at,signal})));
        deadline_at=[deadline_at,a.deadline_at].sort()[0];
        if(!same(a.owner_scope,scope)||!sameTaskState(a.state,turn.task_snapshot))fail();
        await run(()=>requireRetrievalState(a.state,{category_ids:a.state.category_ids},{scope,turn,client,catalog,state:a.state}));
        if(a.state.needs.length){
          const refs=a.state.source_refs.filter(r=>r.field==='needs');
          const messages=(await run(()=>client.query("SELECT id,body,sequence_no FROM ai_messages WHERE conversation_id=$1 AND role='user' AND sequence_no<=$2 AND id=ANY($3::uuid[]) AND (processing_status='completed' OR (id=$4 AND processing_status='processing'))",
            [scope.conversation_id,turn.sequence_no,[...new Set(refs.map(r=>r.message_id))],scope.turn_id]))).rows;
          const entries=refs.map(ref=>({ref,message:messages.find(m=>m.id===ref.message_id)})).filter(e=>e.message);
          if(!validateNeedReferences(a.state.needs,a.state,entries,messages).valid)fail();
        }
        return a;
      }
      const a=await current();
      const id=z.string().uuid().parse(await run(()=>eventRepository.findInsightEvent(scope,decision.insight_ref,client)));
      const old=await run(()=>evidence.verifyEvent(id,scope,client));
      if(old.kind!=='current'||old.envelope.data.insight_ref!==decision.insight_ref)fail();
      const e=old.envelope.evidence[0],original=receiptOf(e);
      if(!same(a.context,original.context_snapshot)||!same(a.policy,original.policy_snapshot))fail();
      if(clock()>=e.expires_at)fail('PRICING_EVIDENCE_EXPIRED');
      const synthetic=a.context.environment==='synthetic_test';
      const repository=synthetic?syntheticRepository:createPricingRepository({clock});
      // Synthetic dependencies are explicit offline fixture readers, never a
      // relabelled production query or live repository path.
      const service=options.sourceAdapter?null:createPricingService({environment:a.context.environment,clock,
        contextProvider:{resolve:async()=>a.context},policyRegistry:{lookup:async()=>a.policy},repository,
        ...(synthetic&&syntheticMetadataProvider?{syntheticMetadataProvider}:{})});
      const captured=options.sourceAdapter?await run(()=>options.sourceAdapter.analyze(a.context,scope,client,{deadline_at,signal,lockSources:true})):null;
      const fresh=captured?captured.capture.outcome:await run(()=>service.analyze({binding_ref:a.context.context_hash},client,{deadline_at,signal}));
      if(fresh.kind!=='analysis')fail(fresh.result.code);
      if(sourceCommitment(original)!==sourceCommitment(fresh.private_manifest)
        ||analyticalDigest(fresh.result)!==e.analytical_digest)fail();
      if(captured&&digest(captured.capture.declarations)!==e.manifest.declaration_digest)fail();
      const latest=await current(),now=instantSchema.parse(clock());
      if(!sameTaskState(a.state,latest.state)||!same({...a,state:null},{...latest,state:null})
        ||now>=e.expires_at||now>=fresh.result.expires_at)fail();
      if(signal?.aborted||now>=deadline_at)fail('PRICING_TIMEOUT');
      const ticket=freeze(boundedParse(verifiedPricingSchema,{validation_version:'pricing-finalization-verified-v1',owner_scope:scope,
        insight_ref:decision.insight_ref,evidence_version:e.evidence_version,location_authority_revision:e.location_authority_revision,
        result:old.envelope.data.result,fresh_computed_at:fresh.result.computed_at,
        fresh_source_read_at:fresh.result.freshness.source_read_at,validated_at:now},12000));
      issued.set(ticket,{client,signal,deadline_at,freshExpiry:fresh.result.expires_at});return ticket;
    }catch(error){if(error instanceof PricingEvidenceError)throw error;fail(error?.code==='PRICING_TIMEOUT'?'PRICING_TIMEOUT':undefined);}
  }});
}
module.exports={createPricingGroundingService,readVerifiedPricing,freeze};
