'use strict';
const {setup}=require('./d3a-fixture');
const {clone,uuid}=require('./helpers');
const {SQL}=require('../../src/ai-v3/repositories/pricing-event.repository');
const {createPricingIntegration}=require('../../src/ai-v3/services/pricing-runtime-integration');
const {createConversationService}=require('../../src/ai-v3/services/conversation.service');
const {createReasoningLoop}=require('../../src/ai-v3/orchestration/reasoning-loop');
const {getAiV3RuntimeConfig}=require('../../src/ai-v3/config/env');
const {modelTaskView}=require('../../src/ai-v3/llm/model-task-view');
const {createController}=require('../../src/ai-v3/http/controller');
const {requestHash}=require('../../src/ai-v3/orchestration/conversation-state');
const {PUBLIC_LISTING_SQL}=require('../../src/pricing/pricing.repository');
const {LEGACY_EVIDENCE_SQL}=require('../../src/ai-v3/repositories/tool-event.repository');
const {systemInstructions}=require('../../src/ai-v3/llm/system-instructions');
function response(decision,capable=true){
  return {status:'completed',output:[{type:'message',role:'assistant',status:'completed',
    content:[{type:'output_text',text:JSON.stringify(capable?{decision}:decision)}]}]};
}
const call=(id='model_pricing',args={},name='get_market_price_insights')=>({status:'completed',
  output:[{type:'function_call',name,call_id:id,arguments:JSON.stringify(args)}]});
async function fixture({production=true,enabled=true,policyState=null,rows=null}={}){
  const f=await setup({production,policyState,...(rows?{rows}:{})});
  const source=clone({...f.owned.turn,processing_status:'completed',finished_at:new Date().toISOString()});
  const oldScope=clone(f.scope);f.scope.turn_id=uuid(8100);
  const db={conversation:{id:f.scope.conversation_id,user_id:f.scope.user_id,task_state:clone(f.owned.state),state_revision:1,
    created_at:'2026-10-19T00:00:00.000Z',updated_at:'2026-10-19T00:00:00.000Z'},turn:null,assistants:[]};
  let sequence=8200,queue=Promise.resolve(),clientSequence=0,now=f.deps.clock();
  const clock=()=>now;
  const log=[],hooks={},settings={enabled,failCommit:false,failState:false,failFinish:false};
  const grant={user_id:f.scope.user_id,conversation_id:f.scope.conversation_id,grant_id:requestHash('server-test-grant'),
    capability:'pricing-analysis-v1a',rollout:'offline_test_only',response_version:'ai-v3-pricing-response-v1a'};
  function client(){
    const base=f.client(),id=++clientSequence;
    return {id,query:jest.fn(async(sql,values=[])=>{
      const text=typeof sql==='string'?sql:sql.text,p=typeof sql==='string'?values:sql.values;
      log.push({kind:'sql',client:id,text,p});
      if(hooks.query)await hooks.query({text,p,client:id});
      if(/^SET LOCAL/.test(text))return {rows:[]};
      if(text.includes('FROM users')){
        return {rows:p[0]===f.scope.user_id?[{id:f.scope.user_id,email:'test@example.invalid',display_name:'Test owner',account_status:'active',roles:['customer']}]:[]};
      }
      if(text.includes('FROM ai_conversations c JOIN ai_messages m')){
        const t=db.turn;
        if(t)t.execution_metadata.tool_calls=f.shared.toolCalls;
        return {rows:t&&p[0]===db.conversation.id&&p[1]===db.conversation.user_id&&p[2]===t.id&&t.processing_status==='processing'?[clone(t)]:[]};
      }
      if(text.includes('FROM ai_messages')){
        const all=[source,...(db.turn?[db.turn]:[]),...db.assistants];
        if(text.includes("role='user'")){
          const ids=Array.isArray(p[2])?p[2]:[p[1]];
          return {rows:all.filter(m=>m.role==='user'&&m.conversation_id===p[0]&&ids.includes(m.id)
            &&(['completed','processing'].includes(m.processing_status))).map(clone)};
        }
        return {rows:[]};
      }
      if(text.includes('AS mentioned'))return {rows:[{mentioned:false}]};
      if(text.includes('FROM locations'))return {rows:[]};
      if(text.startsWith('UPDATE ai_messages')){
        if(text.includes('execution_metadata=execution_metadata ||'))Object.assign(db.turn.execution_metadata,p[2]);
        else if(text.includes('task_snapshot=$4'))db.turn.task_snapshot=clone(p[3]);
        return {rows:db.turn?[{id:db.turn.id}]:[],rowCount:db.turn?1:0};
      }
      if(text==='SELECT * FROM ai_tool_events WHERE conversation_id=$1 AND turn_id=$2 ORDER BY started_at,id'){
        return {rows:f.shared.rows.filter(r=>r.conversation_id===p[0]&&r.turn_id===p[1]).map(clone)};
      }
      if(text===LEGACY_EVIDENCE_SQL){
        const legacy=new Set(['get_service_categories','resolve_location','update_task_state','search_providers','get_provider_details','check_provider_availability']);
        return {rows:p[2]===f.scope.user_id?f.shared.rows.filter(r=>r.conversation_id===p[0]&&r.turn_id===p[1]&&legacy.has(r.tool_name)).map(clone):[]};
      }
      return base.query(sql,values);
    })};
  }
  async function transaction(work){
    const prev=queue;let release;queue=new Promise(resolve=>{release=resolve;});await prev;
    const snapshot={db:clone(db),rows:clone(f.shared.rows),toolCalls:f.shared.toolCalls};
    const c=client();log.push({kind:'begin',client:c.id});
    try{
      const out=await work(c);
      if(settings.failCommit)throw Error('synthetic commit failure');
      log.push({kind:'commit',client:c.id});if(hooks.afterCommit)await hooks.afterCommit(c);
      return out;
    }catch(error){
      Object.assign(db,snapshot.db);f.shared.rows=snapshot.rows;f.shared.toolCalls=snapshot.toolCalls;
      log.push({kind:'rollback',client:c.id});throw error;
    }finally{release();}
  }
  const conversations={
    findOwned:jest.fn(async(id,user,c)=>id===db.conversation.id&&user===db.conversation.user_id?clone(db.conversation):null),
    commitState:jest.fn(async(id,user,rev,state,c)=>{
      log.push({kind:'state',client:c.id});if(settings.failState)return null;
      if(db.conversation.state_revision!==rev)return null;
      db.conversation.task_state=clone(state);db.conversation.state_revision=state.metadata.revision;return clone(db.conversation);
    }),
  };
  const messages={
    findRequest:jest.fn(async(id,request)=>db.turn?.client_request_id===request?clone(db.turn):null),
    findTurn:jest.fn(async(id,turn)=>db.turn?.id===turn?clone(db.turn):null),
    assistant:jest.fn(async(id,turn)=>clone(db.assistants.find(m=>m.turn_id===turn)??null)),
    interruptProcessing:jest.fn(async()=>{
      if(db.turn?.processing_status==='processing'){db.turn.processing_status='interrupted';db.turn.error_code='AI_V3_INTERRUPTED';return 1;}return 0;
    }),
    userTurnCount:jest.fn(async()=>1),
    insertTurn:jest.fn(async(id,body,hash,state,metadata,c)=>{
      db.turn={id:f.scope.turn_id,conversation_id:id,role:'user',sequence_no:'3',body:body.text,structured_content:{context:body.context},
        client_request_id:body.client_request_id,request_hash:hash,input_revision:state.metadata.revision,task_snapshot:clone(state),
        execution_metadata:clone(metadata),processing_status:'processing',finished_at:null};
      return clone(db.turn);
    }),
    insertAssistant:jest.fn(async(id,turn,response,c)=>{
      log.push({kind:'assistant',client:c.id});if(hooks.beforeInsert)await hooks.beforeInsert();
      const row={id:uuid(sequence++),conversation_id:id,turn_id:turn,sequence_no:'4',role:'assistant',structured_content:clone(response),
        finished_at:new Date().toISOString(),created_at:new Date().toISOString()};
      db.assistants.push(row);return clone(row);
    }),
    finish:jest.fn(async(id,turn,status,code,c)=>{
      log.push({kind:'finish',client:c.id,status});if(settings.failFinish&&status==='completed')return null;
      if(db.turn.processing_status!=='processing')return null;
      db.turn.processing_status=status;db.turn.error_code=code;db.turn.finished_at=new Date().toISOString();return clone(db.turn);
    }),
    list:jest.fn(async()=>({rows:[clone(source),...(db.turn?[clone(db.turn)]:[]),...clone(db.assistants)],nextCursor:null})),
  };
  const events=f.owned.options.turnRepository;
  const authorityProvider={resolve:jest.fn(async(s,c)=>{
    const turn=await events.scope(s,c,true);
    return {owner_scope:{...s,task_revision:turn.task_snapshot.metadata.revision},state:clone(turn.task_snapshot),
      context:clone(f.h.input.context),policy:clone(f.h.input.policy),deadline_at:turn.execution_metadata.deadline_at,
      client_capability:'pricing-analysis-v1a'};
  })};
  const admissionProvider={resolve:jest.fn(async()=>settings.enabled?clone(grant):null)};
  const syntheticRepository={sourceKind:'offline_synthetic_fixture',readCohort:jest.fn(async()=>{
    log.push({kind:'synthetic-source'});return {acquisition_version:'pricing-source-read-v1',source_kind:'offline_synthetic_fixture',rows:clone(f.shared.sourceRows)};
  })};
  const deps={mode:'offline_mock',transaction,clock,admissionProvider,authorityProvider,turnRepository:events,catalog:f.owned.catalog,
    ...(!production?{syntheticRepository,syntheticMetadataProvider:f.h.syntheticMetadataProvider}:{})};
  const integration=createPricingIntegration(deps);
  const config=getAiV3RuntimeConfig({AI_V3_ENABLED:'true',AI_V3_PROVIDER:'openai',AI_V3_MODEL:'gpt-6-luna',
    AI_V3_API_KEY:'unused-test-key',AI_V3_REFERENCE_SECRET:'ab'.repeat(32),AI_V3_TIMEOUT_MS:'30000'});
  const model={createResponse:jest.fn()},legacyDispatcher={dispatch:jest.fn()};
  const getContext=async()=>({state:clone(db.turn.task_snapshot),turn:clone(db.turn),
    modelContext:{working_task:modelTaskView(db.turn.task_snapshot),current_user:{text:db.turn.body,trusted_input_context:{form:null,reference:null}},recent_conversation:[]}});
  const loop=createReasoningLoop({client:model,dispatcher:legacyDispatcher,getContext,config,pricingIntegration:integration,
    validateDecision:async()=>{throw Error('No ungrounded recommendation fallback');}});
  const runtime={pricingIntegration:integration,runTurn:loop,timeoutMs:30000};
  const service=createConversationService({config,runtime,transaction,conversations,messages,events,authorize:async(user)=>{
    if(user!==f.scope.user_id)throw Error('Foreign owner');
  }});
  await service.initialize();log.length=0;
  const body={client_request_id:uuid(8300),expected_revision:1,text:'Please reconsider now',context:null};
  function successfulModel(){
    model.createResponse.mockImplementation(async request=>{
      if(hooks.model)await hooks.model(request);
      const observation=request.input.filter(i=>i.type==='function_call_output').at(-1);
      if(!observation)return call();
      const parsed=JSON.parse(observation.output);
      if(!parsed.insight_ref)return response({status:'unavailable',clarification:null});
      return response({schema_version:'ai-v3-pricing-decision-v1a',status:'pricing_analysis',insight_ref:parsed.insight_ref});
    });
  }
  return {...f,oldScope,db,settings,grant,hooks,log,client,transaction,conversations,messages,events,authorityProvider,admissionProvider,deps,integration,
    config,model,legacyDispatcher,getContext,loop,runtime,service,body,syntheticRepository,successfulModel,
    submit:()=>service.submit(f.scope.user_id,f.scope.conversation_id,body),
    setClock(value){now=value;},clock,
    async start(){
      const ticket=await transaction(c=>integration.admitRequest(f.scope,c));
      const metadata={deadline_at:new Date(Date.now()+30000).toISOString(),tool_calls:0,pricing_contract:integration.contract(ticket)};
      db.turn={...clone(source),id:f.scope.turn_id,body:body.text,sequence_no:'3',task_snapshot:clone(f.owned.state),input_revision:1,
        structured_content:{context:null},processing_status:'processing',execution_metadata:metadata,finished_at:null,client_request_id:body.client_request_id,request_hash:'unused'};
      return {ticket,scope:clone(f.scope),runtime:{deadline_at:metadata.deadline_at,signal:new AbortController().signal}};
    },
  };
}
module.exports={fixture,response,call,systemInstructions,SQL,PUBLIC_LISTING_SQL,uuid,clone};

