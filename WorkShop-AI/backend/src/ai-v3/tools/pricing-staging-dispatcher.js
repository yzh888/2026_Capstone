'use strict';

const { toolScopeSchema } = require('../schemas/tool-arguments.schemas');
const { taskStateSchema } = require('../schemas/task-state.schema');
const { requireRetrievalState } = require('../services/eligibility.service');
const { validateNeedReferences } = require('../services/need-provenance');
const { contextSchema,instantSchema } = require('../../pricing/schemas');
const { boundedCall } = require('../../pricing/source-contract');
const { digest,canonicalStringify } = require('../../pricing/primitives');
const { getMarketPriceInsights } = require('./get-market-price-insights');
const { TOOL_NAME,CAPABILITY,modelArguments,ownerSchema,admissionSchema,contextBindingSchema,
  observation,observationSchema,PricingStageError,errorCode,bindingRef,pricingNativeTool } = require('./pricing-stage.contract');

const sameOwner=(a,b)=>['user_id','conversation_id','turn_id'].every(key=>a[key]===b[key]);
const fail=code=>{throw new PricingStageError(code);};
// One instance per owned turn, discarded with that offline harness. Replay/attempt
// state is in-memory only, capped at 20; it is NOT durable V3 tool-event admission.
// Production is unconditionally closed, even if capability/flags are supplied.
function createPricingStagingDispatcher({mode='production',offlineRolloutEnabled=false,legacyTools,
  ownerScope,clock,turnRepository,admissionProvider,contextBinding,pricingService,catalog,locationService}={}) {
  if (typeof legacyTools!=='function') throw new TypeError('Original native-tool provider required.');
  const enabled=mode==='offline_mock' && offlineRolloutEnabled===true;
  let owner=null;
  if (enabled) {
    owner=ownerSchema.parse(ownerScope);
    if (typeof clock!=='function' || typeof turnRepository?.scope!=='function'
      || typeof admissionProvider?.resolve!=='function' || typeof contextBinding?.resolveAndBind!=='function'
      || typeof pricingService?.analyze!=='function' || typeof catalog?.activeCategories!=='function'
      || typeof locationService?.resolveReference!=='function') throw new TypeError('Explicit offline staging dependencies required.');
  }
  const calls=new Map(),attempts=new Set(),admittedIds=new Set();
  let busy=false;
  async function bind(scopeInput,client,runtime) {
    const scope=toolScopeSchema.parse(scopeInput);
    if (!sameOwner(scope,owner)) fail('TURN_NOT_ACTIVE');
    if (!client || typeof client.query!=='function') fail('PRICING_SOURCE_INVALID');
    instantSchema.parse(runtime.deadline_at);
    let deadline_at=runtime.deadline_at;
    const run=operation=>boundedCall(operation,{clock,deadline_at,signal:runtime.signal});
    // Use the existing repository scope guard, including active-customer/owner,
    // processing user turn and deadline. Caller supplies its transaction client.
    const turn=await run(()=>turnRepository.scope(scope,client,true));
    if (turn?.id!==scope.turn_id || turn.conversation_id!==scope.conversation_id
      || turn.role!=='user' || turn.processing_status!=='processing') fail('TURN_NOT_ACTIVE');
    const turnDeadline=instantSchema.parse(turn.execution_metadata.deadline_at);
    deadline_at=[deadline_at,turnDeadline].sort()[0];
    if (runtime.signal?.aborted || clock()>=deadline_at) fail('PRICING_TIMEOUT');
    const state=taskStateSchema.parse(turn.task_snapshot);
    if (state.metadata.revision!==scope.task_revision) fail('STALE_TASK_REVISION');
    const admittedCalls=turn.execution_metadata.tool_calls??0;
    if (!Number.isSafeInteger(admittedCalls) || admittedCalls<0) fail('PRICING_SOURCE_INVALID');
    const admission=admissionSchema.parse(await run(()=>admissionProvider.resolve(scope,turn,client)));
    if (!sameOwner(admission,scope)) fail('TURN_NOT_ACTIVE');
    if (admission.environment!=='offline_mock' || !admission.offline_rollout_enabled) fail('PRICING_DISABLED');
    if (admission.accepted_capability!==CAPABILITY) fail('CLIENT_CAPABILITY_REQUIRED');
    const ctx={scope,state,turn,client,catalog,locationService};
    await run(()=>requireRetrievalState(state,{category_ids:state.category_ids},ctx));
    if (state.needs.length) {
      const refs=state.source_refs.filter(ref=>ref.field==='needs');
      const messages=(await run(()=>client.query("SELECT id,body,sequence_no FROM ai_messages WHERE conversation_id=$1 AND role='user' AND sequence_no<=$2 AND id=ANY($3::uuid[]) AND (processing_status='completed' OR (id=$4 AND processing_status='processing'))",
        [scope.conversation_id,turn.sequence_no,[...new Set(refs.map(ref=>ref.message_id))],scope.turn_id]))).rows;
      const entries=refs.map(ref=>({ref,message:messages.find(m=>m.id===ref.message_id)})).filter(e=>e.message);
      if (!validateNeedReferences(state.needs,state,entries,messages).valid) fail('TASK_INFORMATION_REQUIRED');
    }
    const location=await run(()=>locationService.resolveReference(state.location_ref,scope,catalog,client));
    const binding=contextBindingSchema.parse(await run(()=>contextBinding.resolveAndBind({scope,state,turn,location},client,
      {deadline_at,signal:runtime.signal})));
    const context=contextSchema.parse(binding.context), geo=context.geography;
    if (canonicalStringify(context.categories.map(c=>c.id).sort())!==canonicalStringify([...state.category_ids].sort())
      || context.verified_only!==state.verified_only || !geo?.point || geo.location_ref!==state.location_ref
      || geo.authority_revision!==state.metadata.location_authority.revision
      || Number(geo.point.latitude)!==location.latitude || Number(geo.point.longitude)!==location.longitude
      || geo.summary.input_precision!==location.precision || geo.summary.country_code!==location.country_code
      || geo.summary.city!==location.city || geo.summary.district!==location.district
      || binding.binding_ref!==bindingRef({scope,state,context})) fail('TASK_CONTEXT_MISMATCH');
    return {scope,state,turn,binding,client,pricingService,clock,deadline_at,signal:runtime.signal,admittedCalls};
  }
  return Object.freeze({
    async nativeTools(scope,client,runtime) {
      const legacy=structuredClone(legacyTools());
      if (!enabled) return legacy;
      try {await bind(scope,client,runtime);return [...legacy,pricingNativeTool()];} catch {return legacy;}
    },
    async dispatchModel(name,input,scopeInput,client,runtime) {
      if (name!==TOOL_NAME) return observation('rejected',{code:'UNKNOWN_TOOL'});
      if (!enabled) return observation('rejected',{code:'PRICING_DISABLED'});
      if (!modelArguments.safeParse(input).success) return observation('rejected',{code:'INVALID_TOOL_ARGUMENTS'});
      // Per-turn staging serialization prevents concurrent duplicate acquisition.
      if (busy) return observation('rejected',{code:'TOOL_CALL_IN_PROGRESS'});
      busy=true;
      try {
        const ctx=await bind(scopeInput,client,runtime),id=ctx.scope.call_id;
        const fingerprint=digest({scope:ctx.scope,binding:ctx.binding});
        const previous=calls.get(id);
        if (previous) {
          if (previous.fingerprint!==fingerprint) fail('TOOL_CALL_CONFLICT');
          return structuredClone(previous.observation);
        }
        if (!admittedIds.has(id) && admittedIds.size+ctx.admittedCalls>=20) fail('TOOL_CALL_LIMIT');
        admittedIds.add(id);
        const key=digest({revision:ctx.scope.task_revision,context:ctx.binding.context.context_hash});
        if (attempts.has(key)) fail('PRICING_ALREADY_EVALUATED');
        attempts.add(key); // Includes failed/time-out acquisition; no auto retries.
        let result;
        try {result=await getMarketPriceInsights(input,ctx);}
        catch(error){result=observation('unavailable',{code:errorCode(error)});}
        calls.set(id,{fingerprint,observation:result});
        return observationSchema.parse(structuredClone(result));
      } catch(error) {return observation('rejected',{code:errorCode(error)});}
      finally {busy=false;}
    },
  });
}
module.exports={createPricingStagingDispatcher};
