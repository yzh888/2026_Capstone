'use strict';

const {TOOL_NAME,TOOL_VERSION,ownerSchema,internalArgumentsSchema,storedEventSchema,PricingEvidenceError,boundedParse}=require('../schemas/pricing-evidence.schema');
const {canonicalStringify}=require('../../pricing/primitives');
const {instantSchema}=require('../../pricing/schemas');
const {boundedCall}=require('../../pricing/source-contract');
const {pricingEventDtoSchema}=require('../schemas/pricing-storage.schema');
const equal=(a,b)=>canonicalStringify(a)===canonicalStringify(b);
const fail=code=>{throw new PricingEvidenceError(code);};
// Mockable durable-store contract, no SQL implementation or live wiring:
// withLockedTurn must hold the existing owned active conversation/turn lock in
// ONE transaction; reserveAndCount must atomically insert processing + increment
// total tool_calls, committing BEFORE source acquisition. No reservation deletion.
function createPricingAdmission({mode='production',store,clock}={}){
  if(mode==='offline_mock'&&[clock,store?.withLockedTurn,store?.findCall,store?.findPricingAttempt,store?.reserveAndCount]
    .some(f=>typeof f!=='function'))throw new TypeError('Trusted offline admission store and clock required.');
  return Object.freeze({
    async admit(scopeInput,callId,client){
      if(mode!=='offline_mock')fail('PRICING_EVIDENCE_DISABLED');
      const scope=ownerSchema.parse(scopeInput);
      if(typeof callId!=='string'||!/^[a-zA-Z0-9_-]{1,140}$/.test(callId))fail('INVALID_TOOL_ARGUMENTS');
      const now=instantSchema.parse(clock()),deadline_at=new Date(Date.parse(now)+5000).toISOString();
      return boundedCall(()=>store.withLockedTurn(scope,client,async locked=>{
        // The store authenticates active customer/owned turn, current revision,
        // authority/context/capability and deadline while holding this lock.
        if(!equal(locked.owner_scope,scope))fail('PRICING_AUTHORITY_INVALID');
        if(instantSchema.parse(clock())>=instantSchema.parse(locked.deadline_at))fail('PRICING_TIMEOUT');
        const args=internalArgumentsSchema.parse({task_revision:scope.task_revision,analysis_context_hash:locked.analysis_context_hash});
        const existing=await store.findCall(scope,callId,client);
        if(existing){
          if(existing.tool_name!==TOOL_NAME||existing.tool_version!==TOOL_VERSION)fail('TOOL_CALL_CONFLICT');
          const event=boundedParse(pricingEventDtoSchema,existing,65536);
          if(event.conversation_id!==scope.conversation_id||event.turn_id!==scope.turn_id||event.task_revision!==scope.task_revision
            ||event.call_id!==callId||!equal(event.arguments,args))fail('TOOL_CALL_CONFLICT');
          if(event.status==='processing')fail('TOOL_CALL_IN_PROGRESS');
          if(event.status==='completed'){
            const result=event.result,evidence=result?.evidence[0];
            if(!result||result.tool_event_id!==event.id||result.task_revision!==event.task_revision
              ||!equal(evidence.owner_scope,scope)||evidence.analysis_context_hash!==args.analysis_context_hash)fail('PRICING_EVENT_MISMATCH');
          }else if(event.result!==null)fail('PRICING_EVENT_MISMATCH');
          return {kind:'replay',event};
        }
        const attempted=await store.findPricingAttempt(scope,args.analysis_context_hash,client);
        // All statuses count, including failed/interrupted/crashed processing.
        if(attempted)fail('PRICING_ALREADY_EVALUATED');
        if(!Number.isSafeInteger(locked.tool_calls)||locked.tool_calls<0)fail('PRICING_EVENT_MISMATCH');
        if(locked.tool_calls>=20)fail('TOOL_CALL_LIMIT');
        const event=boundedParse(pricingEventDtoSchema,await store.reserveAndCount({owner_scope:scope,call_id:callId,
          tool_name:TOOL_NAME,tool_version:TOOL_VERSION,arguments:args},client),65536);
        if(event.status!=='processing'||event.result!==null||event.conversation_id!==scope.conversation_id
          ||event.turn_id!==scope.turn_id||event.task_revision!==scope.task_revision||event.call_id!==callId||!equal(event.arguments,args))fail('PRICING_EVENT_MISMATCH');
        return {kind:'admitted',event};
      }),{clock,deadline_at}).catch(error=>{
        if(error instanceof PricingEvidenceError)throw error;
        fail(error?.code==='PRICING_TIMEOUT'?'PRICING_TIMEOUT':'PRICING_ADMISSION_UNAVAILABLE');
      });
    },
  });
}
module.exports={createPricingAdmission};
