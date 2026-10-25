'use strict';
const {z}=require('zod');
const {AppError}=require('../../utils/app-error');
const {responsesSchema,decisionSchema}=require('../schemas/decision.schema');
const {recommendationDecisionSchema}=require('../schemas/recommendation-decision.schema');
const {pricingDecisionSchema}=require('../schemas/pricing-decision.schema');
const {pricingPublicResponseSchema}=require('./pricing-response-mapper');
const {supportedPricingResponseSchema}=require('./pricing-product-response');
const {ownerSchema,authoritySchema}=require('../schemas/pricing-evidence.schema');
const {modelArguments,pricingNativeTool,TOOL_NAME,TOOL_VERSION}=require('../tools/pricing-stage.contract');
const {createPricingRepository}=require('../../pricing/pricing.repository');
const {createPricingEventRepository}=require('../repositories/pricing-event.repository');
const {createPricingDurableAdmission}=require('./pricing-durable-admission.service');
const {createPricingCapturedService}=require('./pricing-source-capture.service');
const {createPricingEvidenceR2Service,createPricingEvidenceV3Service}=require('./pricing-evidence.service');
const {createPricingFinalization}=require('./pricing-finalization.service');
const {loadPricingEvidenceLedger}=require('../orchestration/pricing-evidence-ledger');
const {boundedCall}=require('../../pricing/source-contract');
const {canonicalStringify,digest}=require('../../pricing/primitives');
const instances=new WeakSet(),tickets=new WeakMap(),prepared=new WeakMap();
const obj=shape=>z.object(shape).strict(),hash=z.string().regex(/^[a-f0-9]{64}$/);
const CONTRACT_VERSION='ai-v3-pricing-response-v1a';
const grantSchema=obj({user_id:z.string().uuid(),conversation_id:z.string().uuid(),grant_id:hash,
  capability:z.literal('pricing-analysis-v1a'),rollout:z.enum(['offline_test_only','approved_pilot']),response_version:z.literal(CONTRACT_VERSION)});
const contractSchema=obj({response_version:z.literal(CONTRACT_VERSION),grant_id:hash});
const terminalSchema=obj({decision:z.union([recommendationDecisionSchema,decisionSchema,pricingDecisionSchema])});
const errorCodes=['INVALID_TOOL_ARGUMENTS','TOOL_CALL_CONFLICT','TOOL_CALL_IN_PROGRESS','TOOL_CALL_LIMIT',
  'PRICING_ALREADY_EVALUATED','PRICING_SOURCE_UNAVAILABLE','PRICING_SOURCE_INVALID','PRICING_RESOURCE_LIMIT',
  'PRICING_TIMEOUT','PRICING_INTERRUPTED','PRICING_EVIDENCE_EXPIRED','PRICING_CAPABILITY_REQUIRED'];
const unavailableSchema=obj({schema_version:z.literal('pricing-runtime-unavailable-v1'),tool_name:z.literal(TOOL_NAME),
  tool_version:z.literal(TOOL_VERSION),status:z.literal('unavailable'),code:z.enum(errorCodes),
  retryable:z.literal(false),statistics:z.null(),insight_ref:z.null()});
const equal=(a,b)=>canonicalStringify(a)===canonicalStringify(b);
function fail(code='PRICING_CAPABILITY_REQUIRED'){throw new AppError(409,code,'Pricing request cannot be completed safely.');}
function isPricingIntegration(value){return instances.has(value);}
const pricingInstructions='\nPRICING CONTRACT ai-v3-pricing-prompt-v1a: For questions about local prices, a selected provider price, quotation comparison, price history, time periods, request demand or its forecast, use get_market_price_insights after confirming category and location through the existing tools. When the current user explicitly names the service destination and resolve_location returns one matching catalogue location, use update_task_state, setting task.location_selection to the observed location_id and task.category_ids to the supported category IDs before Pricing; check accepted=true. Do not ask the user to repeat that same city merely because the resolver result has not yet been committed to Task State. Resolver output alone grants no authority: ambiguous, conflicting, withdrawn or unsupported user location evidence still requires clarification. The server asks for any missing comparable package; do not infer one from a generic service name. Ordinary provider searches still use the original six tools. Only the supplied seventh tool may observe a listing insight. Its arguments must be {}. Never invent or alter amounts, policy, scope, counts, explanation, selectors or provenance. A Pricing terminal decision is exactly {schema_version:"ai-v3-pricing-decision-v1a",status:"pricing_analysis",insight_ref:"observed current UUID"} inside the strict decision protocol field. Choose only a selector actually returned in current pricing observations. A reference selects an observation; it is not provider evidence. Unavailable/resource failures are not no_match or market insufficiency. All displayed Pricing text/numbers are rendered by the server after fresh validation. Historical responses are non-authoritative. Synthetic fixtures are never real-market prices. For this capability only, return all terminal choices in the single decision protocol field.';
// Default startup is disabled. Only explicit trusted Backend composition creates
// this seam; a future pilot also needs a current admission and deployment gate.
// HTTP/model objects cannot mint request tickets or approval providers.
function createPricingIntegration(options={}){
  if(options.mode===undefined||options.mode==='disabled')return null;
  const pilot=options.mode==='authorized_pilot';
  if(pilot?(options.sourceAdapter?.evidenceVersion!=='r3'||typeof options.deploymentGate?.resolve!=='function')
    :(options.mode!=='offline_mock'||process.env.NODE_ENV!=='test'))fail('PRICING_DISABLED');
  const {transaction,clock,admissionProvider,authorityProvider,turnRepository,catalog,syntheticRepository,syntheticMetadataProvider}=options;
  const product=options.productFinalizer;
  if(product&&[product.prepare,product.validate].some(f=>typeof f!=='function'))throw new TypeError('Trusted product finalizer required.');
  if([transaction,clock,admissionProvider?.resolve,authorityProvider?.resolve,turnRepository?.scope,catalog?.activeCategories].some(f=>typeof f!=='function')){
    throw new TypeError('Explicit trusted test composition required.');
  }
  const check=runtime=>{
    if(!pilot&&process.env.NODE_ENV!=='test')fail('PRICING_DISABLED');
    if(runtime&&(runtime.signal?.aborted||clock()>=runtime.deadline_at))fail('PRICING_TIMEOUT');
  };
  const transact=work=>transaction(async client=>{
    await client.query("SET LOCAL statement_timeout='5s'");await client.query("SET LOCAL lock_timeout='5s'");
    return work(client);
  });
  async function grant(scope,client){
    check();let value;
    try{value=await admissionProvider.resolve({user_id:scope.user_id,conversation_id:scope.conversation_id},client);}catch{fail();}
    if(value===null)return null;
    const parsed=grantSchema.safeParse(value);if(!parsed.success)fail();
    let accepted=parsed.data;
    if(accepted.user_id!==scope.user_id||accepted.conversation_id!==scope.conversation_id)fail();
    if(accepted.rollout!==(pilot?'approved_pilot':'offline_test_only'))fail();
    if(pilot){
      const approval=obj({enabled:z.literal(true),pilot_approval:z.string().min(1).max(160),
        dataset_approval:z.string().min(1).max(160),policy_approval:z.string().min(1).max(160)}).parse(await options.deploymentGate.resolve(scope,client));
      accepted={...accepted,grant_id:digest({grant_id:accepted.grant_id,approval})};
    }
    return accepted;
  }
  function proof(ticket,scope){
    check();const p=tickets.get(ticket);
    if(!p||p.owner.user_id!==scope.user_id||p.owner.conversation_id!==scope.conversation_id)fail();
    return p;
  }
  async function accepted(ticket,scope,client,runtime){
    check(runtime);const p=proof(ticket,scope),current=await grant(scope,client);
    if(!current||!equal(current,p.grant))fail();
    return p;
  }
  function deps(ticket,runtime){
    return {mode:'offline_mock',clock,turnRepository,catalog,evidenceVersion:options.sourceAdapter?'r3':'r2',sourceAdapter:options.sourceAdapter,
      authorityProvider:{resolve:async(scope,client)=>{
        await accepted(ticket,scope,client,runtime);
        const value=authoritySchema.parse(await authorityProvider.resolve(scope,client,runtime));
        check(runtime);return value;
      }}};
  }
  function bound(ticket,scope,runtime){
    const d=deps(ticket,runtime),repository=createPricingEventRepository(d);
    return {d,repository,...repository.bind(scope,runtime)};
  }
  async function ledger(ticket,scope,client,runtime){
    const b=bound(ticket,scope,runtime);
    return loadPricingEvidenceLedger({mode:'offline_mock',scope,client,clock,eventRepository:b.eventRepository,
      evidenceService:(options.sourceAdapter?createPricingEvidenceV3Service:createPricingEvidenceR2Service)({...b.d,eventRepository:b.eventRepository,sourceCapture:b.sourceCapture})});
  }
  function contract(ticket){return ticket?{response_version:CONTRACT_VERSION,grant_id:proof(ticket,tickets.get(ticket)?.owner??{}).grant.grant_id}:null;}
  function compatible(turn,ticket){
    const stored=turn?.execution_metadata?.pricing_contract??null,current=contract(ticket);
    if(!equal(stored,current))fail('PRICING_COMPATIBILITY_CONFLICT');
    if(stored)contractSchema.parse(stored);
  }
  function unavailable(error){
    const code=errorCodes.includes(error?.code)?error.code:error?.name==='ZodError'?'INVALID_TOOL_ARGUMENTS':'PRICING_SOURCE_UNAVAILABLE';
    return unavailableSchema.parse({schema_version:'pricing-runtime-unavailable-v1',tool_name:TOOL_NAME,tool_version:TOOL_VERSION,
      status:'unavailable',code,retryable:false,statistics:null,insight_ref:null});
  }
  const integration=Object.freeze({
    usesTransaction:value=>value===transaction,
    async admitRequest(scope,client,request){
      if(product&&request?.pricing_response_version!==(product.responseVersion??'pricing-product-v1'))return null;
      const acceptedGrant=await grant(scope,client);if(!acceptedGrant)return null;
      const ticket=Object.freeze({});tickets.set(ticket,{owner:{user_id:scope.user_id,conversation_id:scope.conversation_id},grant:acceptedGrant});
      return ticket;
    },
    async admitHistory(scope,client){
      const acceptedGrant=await grant(scope,client);if(!acceptedGrant)return null;
      const ticket=Object.freeze({});tickets.set(ticket,{owner:{user_id:scope.user_id,conversation_id:scope.conversation_id},grant:acceptedGrant});
      return ticket;
    },
    contract,compatible,
    async authorize(ticket,scope,client,runtime){
      ownerSchema.parse(scope);await accepted(ticket,scope,client,runtime);
      compatible(await turnRepository.scope(scope,client,true),ticket);
      const b=bound(ticket,scope,runtime);
      await b.admissionStore.withLockedTurn(scope,client,async()=>{});check(runtime);
    },
    async context(ticket,scope,runtime){
      return transact(async client=>{
        if(product&&options.allowUnpreparedContext){
          ownerSchema.parse(scope);await accepted(ticket,scope,client,runtime);
          const turn=await turnRepository.scope(scope,client,true),state=turn.task_snapshot;
          compatible(turn,ticket);
          if(state.category_ids.length!==1||state.metadata.location_authority.status!=='active')
            return {schema_version:'pricing-observed-selectors-v1',insight_refs:[]};
        }
        await integration.authorize(ticket,scope,client,runtime);
        const l=await ledger(ticket,scope,client,runtime),selectors=await l.selectors();
        return {schema_version:'pricing-observed-selectors-v1',insight_refs:selectors};
      });
    },
    nativeTool(){
      const tool=pricingNativeTool();
      return {...tool,description:'Analyze comparable local listing prices, selected provider price, owned quotation comparison, observed history, time periods, request demand and initial forecast. Arguments {} only. The server owns customer selections, policy, source acquisition and deterministic display. Never use the aggregate as provider facts.'};
    },
    instructionsFor(base){
      return base.replace('Tools are exactly the six supplied native functions.','Tools are exactly the seven supplied native functions for this authorized Pricing session.')
        .replace('Use the strict Phase 4 decision schema, including empty recommendations for non-recommendation statuses.',
          'Use the supplied strict decision protocol: one decision field containing either the original task/recommendation branch or the exact reference-only Pricing branch.')
        +pricingInstructions;
    },
    outputSchema(){
      const out=responsesSchema(terminalSchema);
      // Preserve the legacy nested question/field constraints as well.
      out.properties.decision.anyOf[0]=responsesSchema(recommendationDecisionSchema);
      out.properties.decision.anyOf[1]=responsesSchema(decisionSchema);return out;
    },
    parseTerminal:raw=>terminalSchema.parse(raw).decision,
    async select(decision,ticket,scope,runtime){
      pricingDecisionSchema.parse(decision);
      return transact(async client=>{
        await integration.authorize(ticket,scope,client,runtime);
        return (await ledger(ticket,scope,client,runtime)).resolve(decision.insight_ref);
      });
    },
    async dispatch(args,scopeWithCall,ticket,runtime){
      let eventId,acquisitionFailure;
      const {call_id,...rawScope}=scopeWithCall;
      try{
        modelArguments.parse(args);const scope=ownerSchema.parse(rawScope);
        proof(ticket,scope);
        const b=bound(ticket,scope,runtime);
        const admission=createPricingDurableAdmission({mode:'offline_mock',clock,transaction:transact,repository:b.repository});
        const admitted=await admission.admit(scope,call_id,runtime); // Resolves only AFTER commit.
        eventId=admitted.event.id;
        if(admitted.kind==='replay'){
          if(admitted.event.status!=='completed')return unavailable({code:admitted.event.status==='interrupted'?'PRICING_INTERRUPTED':'PRICING_SOURCE_UNAVAILABLE'});
          return await transact(async client=>(await ledger(ticket,scope,client,runtime)).resolve(admitted.event.result.data.insight_ref));
        }
        await transact(async client=>{
          await integration.authorize(ticket,scope,client,runtime);
          const current=await b.d.authorityProvider.resolve(scope,client);
          const synthetic=current.context.environment==='synthetic_test';
          if(!options.sourceAdapter&&synthetic&&(!syntheticRepository||!syntheticMetadataProvider))fail('PRICING_SOURCE_INVALID');
          const producer=createPricingCapturedService({mode:'offline_mock',clock,environment:current.context.environment,
            contextProvider:{resolve:async()=>current.context},policyRegistry:{lookup:async()=>current.policy},
            repository:synthetic?syntheticRepository:createPricingRepository({clock}),
            ...(synthetic?{syntheticMetadataProvider}:{})});
          const out=await boundedCall(()=>options.sourceAdapter
            ?options.sourceAdapter.analyze(current.context,scope,client,runtime)
            :producer.analyze({binding_ref:current.context.context_hash},client,runtime),{...runtime,clock});
          if(out.kind!=='captured_analysis'){
            acquisitionFailure=unavailable({code:out.result.code});await b.completeError(eventId,out.result.code,client);return;
          }
          await b.completeSuccess(eventId,out.capture,client);
        });
        if(acquisitionFailure)return acquisitionFailure;
        return await transact(async client=>{
          const event=await b.eventRepository.get(eventId,client);
          if(event.status!=='completed')return unavailable({code:'PRICING_SOURCE_UNAVAILABLE'});
          return (await ledger(ticket,scope,client,runtime)).resolve(event.result.data.insight_ref);
        });
      }catch(error){
        if(eventId){
          // Completion transaction may have rolled back. Keep the committed
          // reservation; best-effort error completion never retries acquisition.
          try{await transact(client=>bound(ticket,rawScope,runtime).completeError(eventId,unavailable(error).code,client));}catch{}
        }
        return unavailable(error);
      }
    },
    async prepare(decision,ticket,scope,client,runtime){
      await integration.authorize(ticket,scope,client,runtime);
      const b=bound(ticket,scope,runtime);
      const finalizer=createPricingFinalization({...b.d,eventRepository:b.eventRepository,sourceCapture:b.sourceCapture,
        ...(syntheticRepository?{syntheticRepository,syntheticMetadataProvider}:{})});
      const final=product?await finalizer.prepareWithResult(decision,scope,client,runtime):null;
      const dto=product?await product.prepare(final.dto,scope,client,final.result):await finalizer.prepare(decision,scope,client,runtime);
      prepared.set(dto,{ticket,scope:structuredClone(scope),client,decision});return dto;
    },
    async beforeSave(dto,ticket,scope,client,runtime){
      const p=prepared.get(dto);
      if(!p||p.ticket!==ticket||p.client!==client||!equal(p.scope,scope))fail('PRICING_FINALIZATION_REQUIRED');
      await integration.authorize(ticket,scope,client,runtime);
      (product?supportedPricingResponseSchema:pricingPublicResponseSchema).parse(dto);check(runtime);
      if(options.sourceAdapter){
        const b=bound(ticket,scope,runtime);
        await createPricingFinalization({...b.d,eventRepository:b.eventRepository,sourceCapture:b.sourceCapture})
          .prepareWithResult(p.decision,scope,client,runtime);
      }
      if(product)await product.validate(dto,scope,client);
      if(dto.pricing.expires_at<=clock())fail('PRICING_EVIDENCE_EXPIRED');
    },
    readSaved(value,turn,ticket){
      compatible(turn,ticket);if(!ticket)fail('PRICING_COMPATIBILITY_CONFLICT');
      const parsed=(product?supportedPricingResponseSchema:pricingPublicResponseSchema).safeParse(value);
      if(!parsed.success)fail('PRICING_COMPATIBILITY_CONFLICT');return parsed.data;
    },
    readHistory(value,turn,ticket){
      // Ownership is checked by the conversation service before this call.
      // Require current admission; the new r3 reader supports older DTO versions
      // without using their evidence for a new turn. Older readers keep their
      // exact original grant compatibility rule.
      if(options.sourceAdapter?.evidenceVersion!=='r3')return integration.readSaved(value,turn,ticket);
      proof(ticket,tickets.get(ticket)?.owner??{});
      if(!contractSchema.safeParse(turn?.execution_metadata?.pricing_contract).success)fail('PRICING_COMPATIBILITY_CONFLICT');
      const parsed=supportedPricingResponseSchema.safeParse(value);
      if(!parsed.success)fail('PRICING_COMPATIBILITY_CONFLICT');return parsed.data;
    },
  });
  instances.add(integration);return integration;
}
module.exports={createPricingIntegration,isPricingIntegration,terminalSchema,unavailableSchema,CONTRACT_VERSION};
