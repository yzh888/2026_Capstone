'use strict';
const {z}=require('zod');
const {digest,canonicalStringify}=require('../../pricing/primitives');
const {instantSchema}=require('../../pricing/schemas');
const {boundedCall}=require('../../pricing/source-contract');
const {ownerSchema,authoritySchema,internalArgumentsSchema,PricingEvidenceError,boundedParse}=require('../schemas/pricing-evidence.schema');
const {sourceCaptureSchema,storageRecordSchema,physicalRowSchema,pricingEventDtoSchema,storageErrorSchema,
  TOOL_NAME,TOOL_VERSION,MAX_RESULT_BYTES,MAX_EVENT_BYTES}=require('../schemas/pricing-storage.schema');
const {createPricingEvidenceService,createPricingEvidenceR2Service,createPricingEvidenceV3Service,verifyCapturedSource,queryContextHash}=require('../services/pricing-evidence.service');
const {requireRetrievalState}=require('../services/eligibility.service');
const {validateNeedReferences}=require('../services/need-provenance');
const {hasActiveLocationAuthority}=require('../services/location-authority.service');
const {sameTaskState}=require('../services/pricing-task-state');
const equal=(a,b)=>canonicalStringify(a)===canonicalStringify(b);
const fail=code=>{throw new PricingEvidenceError(code||'PRICING_STORAGE_INVALID');};
const projection="e.id,e.conversation_id,e.turn_id,e.call_id,e.tool_name,e.tool_version,e.task_revision,e.arguments,e.status,CASE WHEN e.tool_name='get_market_price_insights' THEN e.result ELSE NULL END AS result,e.error_code";
const owned=" FROM ai_tool_events e JOIN ai_conversations c ON c.id=e.conversation_id WHERE c.user_id=$1 AND e.conversation_id=$2 AND e.turn_id=$3";
const SQL=Object.freeze({
  get:'SELECT '+projection+owned+' AND e.id=$4 LIMIT 2',
  call:'SELECT '+projection+owned+' AND e.call_id=$4 LIMIT 2',
  attempt:'SELECT '+projection+owned+" AND e.tool_name='get_market_price_insights' AND e.task_revision=$4 AND e.arguments->>'analysis_context_hash'=$5 ORDER BY e.started_at,e.id LIMIT 2",
  insight:'SELECT '+projection+owned+" AND e.tool_name='get_market_price_insights' AND e.task_revision=$4 AND e.status='completed' AND e.result->'envelope'->'data'->>'insight_ref'=$5 LIMIT 2",
  ids:"SELECT e.id"+owned+" AND e.tool_name='get_market_price_insights' AND e.task_revision=$4 ORDER BY e.started_at,e.id LIMIT 21",
  reserve:"WITH counted AS (UPDATE ai_messages m SET execution_metadata=jsonb_set(m.execution_metadata,'{tool_calls}',to_jsonb(COALESCE((m.execution_metadata->>'tool_calls')::integer,0)+1)) FROM ai_conversations c WHERE m.id=$3 AND m.conversation_id=$2 AND c.id=m.conversation_id AND c.user_id=$1 AND m.role='user' AND m.processing_status='processing' AND (m.execution_metadata->>'deadline_at')::timestamptz>clock_timestamp() AND (m.task_snapshot->'metadata'->>'revision')::integer=$4 AND COALESCE((m.execution_metadata->>'tool_calls')::integer,0)<20 RETURNING m.id), inserted AS (INSERT INTO ai_tool_events(conversation_id,turn_id,call_id,tool_name,tool_version,task_revision,arguments,status) SELECT $2,$3,$5,'get_market_price_insights',$6,$4,$7,'processing' FROM counted RETURNING *) SELECT "+projection+' FROM inserted e',
  finish:"UPDATE ai_tool_events e SET status=$5,result=$6,error_code=$7,finished_at=NOW() FROM ai_conversations c,ai_messages m WHERE e.id=$4 AND e.conversation_id=$2 AND e.turn_id=$3 AND c.id=e.conversation_id AND c.user_id=$1 AND m.id=e.turn_id AND m.conversation_id=e.conversation_id AND m.role='user' AND m.processing_status='processing' AND (m.execution_metadata->>'deadline_at')::timestamptz>clock_timestamp() AND e.status='processing' RETURNING "+projection,
});
function receiptFrom(envelope){
  const e=envelope.evidence[0],{manifest_version,population_provenance_state,receipt_digest,configuration,configuration_digest,declaration_digest,...fields}=e.manifest;
  return {receipt_version:'pricing-acquisition-receipt-v1',source_snapshot_digest:e.source_snapshot_digest,...fields};
}
// No pool, transaction owner or live composition. Every method requires the
// caller's existing Backend client; that caller owns commit/rollback and locks.
function createPricingEventRepository(options={}){
  const {mode='production',clock,turnRepository,authorityProvider,catalog,evidenceVersion='r2',sourceAdapter}=options;
  if(mode==='offline_mock'&&([clock,turnRepository?.scope,authorityProvider?.resolve,catalog?.activeCategories].some(f=>typeof f!=='function')
    ||!['v1a','r2','r3'].includes(evidenceVersion)))throw new TypeError('Trusted Pricing persistence dependencies required.');
  function bind(scopeInput,runtime){
    if(mode!=='offline_mock')fail('PRICING_EVIDENCE_DISABLED');
    const scope=ownerSchema.parse(scopeInput),params=[scope.user_id,scope.conversation_id,scope.turn_id];
    let deadline_at=instantSchema.parse(runtime.deadline_at);const signal=runtime.signal;
    const checkDeadline=()=>{if(signal?.aborted||instantSchema.parse(clock())>=deadline_at)fail('PRICING_TIMEOUT');};
    const run=operation=>boundedCall(operation,{clock,deadline_at,signal});
    const guarded=fn=>async(...args)=>{try{return await fn(...args);}catch(error){
      if(error instanceof PricingEvidenceError)throw error;fail(error?.code==='PRICING_TIMEOUT'?'PRICING_TIMEOUT':'PRICING_STORAGE_UNAVAILABLE');
    }};
    async function query(client,text,values){
      if(!client||typeof client.query!=='function')fail();
      return run(()=>client.query({text,values,signal,query_timeout:Math.min(5000,Date.parse(deadline_at)-Date.parse(clock()))}));
    }
    async function authorize(client){
      const turn=await run(()=>turnRepository.scope(scope,client,true));
      const a=authoritySchema.parse(await run(()=>authorityProvider.resolve(scope,client,{deadline_at,signal}))),g=a.context.geography,s=a.state;
      deadline_at=[deadline_at,a.deadline_at,instantSchema.parse(turn.execution_metadata.deadline_at)].sort()[0];checkDeadline();
      if(!equal(a.owner_scope,scope)||!sameTaskState(s,turn.task_snapshot)||turn.id!==scope.turn_id||turn.conversation_id!==scope.conversation_id
        ||turn.role!=='user'||turn.processing_status!=='processing'||!hasActiveLocationAuthority(s)
        ||clock()>=[deadline_at,a.deadline_at,instantSchema.parse(turn.execution_metadata.deadline_at)].sort()[0]
        ||g!==null&&(s.location_ref!==g.location_ref||g.authority_revision!==s.metadata.location_authority.revision
          ||g.point&&(Number(g.point.latitude)!==s.metadata.location.latitude||Number(g.point.longitude)!==s.metadata.location.longitude))
        ||!equal([...s.category_ids].sort(),a.context.categories.map(c=>c.id).sort())||s.verified_only!==a.context.verified_only)fail('PRICING_AUTHORITY_INVALID');
      await run(()=>requireRetrievalState(s,{category_ids:s.category_ids},{scope,state:s,turn,client,catalog}));
      if(s.needs.length){
        const refs=s.source_refs.filter(r=>r.field==='needs');
        const messages=(await query(client,"SELECT id,body,sequence_no FROM ai_messages WHERE conversation_id=$1 AND role='user' AND sequence_no<=$2 AND id=ANY($3::uuid[]) AND (processing_status='completed' OR (id=$4 AND processing_status='processing'))",
          [scope.conversation_id,turn.sequence_no,[...new Set(refs.map(r=>r.message_id))],scope.turn_id])).rows;
        const entries=refs.map(ref=>({ref,message:messages.find(m=>m.id===ref.message_id)})).filter(e=>e.message);
        if(!validateNeedReferences(s.needs,s,entries,messages).valid)fail('PRICING_AUTHORITY_INVALID');
      }
      return {authority:a,turn};
    }
    function map(raw,a,{foreignCall=false}={}){
      const row=boundedParse(physicalRowSchema,raw,MAX_EVENT_BYTES);
      if(row.conversation_id!==scope.conversation_id||row.turn_id!==scope.turn_id)fail();
      if(foreignCall&&(row.tool_name!==TOOL_NAME||row.tool_version!==TOOL_VERSION))return row;
      if(row.tool_name!==TOOL_NAME||row.tool_version!==TOOL_VERSION)fail('PRICING_EVENT_VERSION');
      const args=internalArgumentsSchema.parse(row.arguments);
      if(row.task_revision!==scope.task_revision||args.task_revision!==scope.task_revision
        ||args.analysis_context_hash!==a.context.context_hash)fail('PRICING_CONTEXT_MISMATCH');
      const record=row.result;
      if(record){
        boundedParse(storageRecordSchema,record,MAX_RESULT_BYTES);
        if(!equal(record.owner_scope,scope))fail();
      }
      if(row.status==='completed'){
        if(record?.outcome!=='success'||row.error_code!==null)fail();
        const v=record.envelope,e=v.evidence[0];
        if(v.tool_event_id!==row.id||v.task_revision!==row.task_revision||e.location_authority_revision!==a.state.metadata.location_authority.revision
          ||e.query_context_hash!==queryContextHash(a,args)||v.observed_at>clock()||v.expires_at<=clock())fail('PRICING_EVIDENCE_EXPIRED');
        const verified=record.original_capture.capture_version==='pricing-source-capture-v3'&&evidenceVersion==='r3'
          ?sourceAdapter.verify(record.original_capture,a):verifyCapturedSource(record.original_capture,a);
        if(!equal(verified.result,v.data.result)||!equal(verified.receipt,receiptFrom(v)))fail('PRICING_CAPTURE_MISMATCH');
      }else if(row.status==='processing'){
        if(record!==null||row.error_code!==null)fail();
      }else if(record!==null){
        if(record.outcome!=='error'||record.error.code!==row.error_code)fail();
      }else if(row.status!=='interrupted'||row.error_code!=='AI_V3_INTERRUPTED')fail();
      const {error_code,...dto}=row;
      return pricingEventDtoSchema.parse({...dto,result:row.status==='completed'?record.envelope:null});
    }
    async function one(client,text,values,foreignCall=false){
      const {authority}=await authorize(client),result=await query(client,text,values);
      if(!Array.isArray(result.rows)||result.rows.length>1)fail('PRICING_EVENT_AMBIGUOUS');
      return {event:result.rows[0]?map(result.rows[0],authority,{foreignCall}):null,raw:result.rows[0],authority};
    }
    const get=guarded(async(id,client)=>{
      z.string().uuid().parse(id);const value=await one(client,SQL.get,[...params,id]);
      if(!value.event||value.event.id!==id)fail('PRICING_EVENT_MISSING');return value.event;
    });
    const eventRepository=Object.freeze({get,
      findInsightEvent:guarded(async(trustedScope,selector,client)=>{
        if(!equal(scope,ownerSchema.parse(trustedScope)))fail();z.string().uuid().parse(selector);
        const value=await one(client,SQL.insight,[...params,scope.task_revision,selector]);
        if(!value.event||value.event.status!=='completed'||value.event.result.data.insight_ref!==selector)fail('PRICING_EVENT_MISSING');return value.event.id;
      }),
      listPricingIds:guarded(async(trustedScope,client)=>{
        if(!equal(scope,ownerSchema.parse(trustedScope)))fail();await authorize(client);
        const rows=(await query(client,SQL.ids,[...params,scope.task_revision])).rows;
        if(!Array.isArray(rows)||rows.length>20)fail('PRICING_RESOURCE_LIMIT');
        const ids=rows.map(r=>z.object({id:z.string().uuid()}).strict().parse(r).id);
        if(new Set(ids).size!==ids.length)fail('PRICING_EVENT_AMBIGUOUS');return ids;
      }),
    });
    const sourceCapture=Object.freeze({load:guarded(async(event,client)=>{
      const value=await one(client,SQL.get,[...params,z.string().uuid().parse(event.id)]);
      if(!value.event||value.event.status!=='completed'||!equal(value.event,event))fail('PRICING_EVENT_MISSING');
      return structuredClone(value.raw.result.original_capture);
    })});
    const completeSuccess=guarded(async(id,rawCapture,client)=>{
      const capture=boundedParse(sourceCaptureSchema,rawCapture,MAX_RESULT_BYTES),event=await get(id,client);
      if(event.status!=='processing')fail('PRICING_EVENT_TERMINAL');
      const factory=evidenceVersion==='r3'?createPricingEvidenceV3Service:evidenceVersion==='r2'?createPricingEvidenceR2Service:createPricingEvidenceService;
      const service=factory({mode,clock,authorityProvider,eventRepository,sourceAdapter,sourceCapture:{load:async()=>capture}});
      const envelope=await run(()=>service.create(id,scope,client));
      const record=boundedParse(storageRecordSchema,{storage_version:'pricing-event-source-record-v1',owner_scope:scope,outcome:'success',
        envelope,original_capture:capture,capture_digest:digest(capture),error:null},MAX_RESULT_BYTES);
      const projected={...event,result:record,status:'completed',error_code:null};boundedParse(physicalRowSchema,projected,MAX_EVENT_BYTES);
      const {authority}=await authorize(client);
      map(projected,authority); // Recheck current bindings before issuing any write.
      const rows=(await query(client,SQL.finish,[...params,id,'completed',record,null])).rows;
      if(!Array.isArray(rows)||rows.length!==1)fail('PRICING_EVENT_TERMINAL');return map(rows[0],authority);
    });
    const completeError=guarded(async(id,code,client)=>{
      const error=storageErrorSchema.parse({code,retryable:false}),event=await get(id,client);
      if(event.status!=='processing')fail('PRICING_EVENT_TERMINAL');
      const record=boundedParse(storageRecordSchema,{storage_version:'pricing-event-source-record-v1',owner_scope:scope,outcome:'error',
        envelope:null,original_capture:null,capture_digest:null,error},MAX_RESULT_BYTES);
      const {authority}=await authorize(client),rows=(await query(client,SQL.finish,[...params,id,code==='PRICING_INTERRUPTED'?'interrupted':'failed',record,code])).rows;
      if(!Array.isArray(rows)||rows.length!==1)fail('PRICING_EVENT_TERMINAL');return map(rows[0],authority);
    });
    const admissionStore=Object.freeze({
      withLockedTurn:guarded(async(s,client,work)=>{
        if(!equal(s,scope))fail();const {authority,turn}=await authorize(client);
        return run(()=>work({owner_scope:scope,analysis_context_hash:authority.context.context_hash,
          tool_calls:turn.execution_metadata.tool_calls??0,deadline_at:[deadline_at,authority.deadline_at,turn.execution_metadata.deadline_at].sort()[0]}));
      }),
      findCall:guarded(async(s,callId,client)=>{
        if(!equal(s,scope))fail();const {authority}=await authorize(client),rows=(await query(client,SQL.call,[...params,callId])).rows;
        if(!Array.isArray(rows)||rows.length>1)fail('PRICING_EVENT_AMBIGUOUS');if(!rows.length)return null;
        const row=boundedParse(physicalRowSchema,rows[0],MAX_EVENT_BYTES);
        if(row.conversation_id!==scope.conversation_id||row.turn_id!==scope.turn_id||row.call_id!==callId)fail();
        if(row.tool_name!==TOOL_NAME||row.tool_version!==TOOL_VERSION||row.task_revision!==scope.task_revision
          ||!equal(row.arguments,{task_revision:scope.task_revision,analysis_context_hash:authority.context.context_hash})){
          const {error_code,...identity}=row;return {...identity,result:null}; // Conflict identity only; no private capture.
        }
        return map(row,authority);
      }),
      findPricingAttempt:guarded(async(s,hash,client)=>{
        if(!equal(s,scope))fail();await authorize(client);const rows=(await query(client,SQL.attempt,[...params,scope.task_revision,hash])).rows;
        if(!Array.isArray(rows)||rows.length>1)fail('PRICING_EVENT_AMBIGUOUS');return rows[0]?{attempted:true}:null;
      }),
      reserveAndCount:guarded(async(input,client)=>{
        input=z.object({owner_scope:ownerSchema,call_id:z.string().regex(/^[a-zA-Z0-9_-]{1,140}$/),
          tool_name:z.literal(TOOL_NAME),tool_version:z.literal(TOOL_VERSION),arguments:internalArgumentsSchema}).strict().parse(input);
        if(!equal(input.owner_scope,scope)||input.tool_name!==TOOL_NAME||input.tool_version!==TOOL_VERSION)fail();
        const {authority}=await authorize(client),args=internalArgumentsSchema.parse(input.arguments);
        if(args.analysis_context_hash!==authority.context.context_hash||args.task_revision!==scope.task_revision)fail();
        const rows=(await query(client,SQL.reserve,[...params,scope.task_revision,input.call_id,TOOL_VERSION,args])).rows;
        if(!Array.isArray(rows)||rows.length!==1)fail('TOOL_CALL_LIMIT');return map(rows[0],authority);
      }),
    });
    return Object.freeze({eventRepository,sourceCapture,completeSuccess,completeError,admissionStore,checkDeadline});
  }
  return Object.freeze({bind});
}
module.exports={createPricingEventRepository,SQL};
