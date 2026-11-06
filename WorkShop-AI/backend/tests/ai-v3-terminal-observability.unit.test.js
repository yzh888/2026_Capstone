'use strict';
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {createEvents}=require('../src/ai-v3/observability/events');
const {createReasoningLoop}=require('../src/ai-v3/orchestration/reasoning-loop');
const {getAiV3RuntimeConfig}=require('../src/ai-v3/config/env');
const {initialTaskState}=require('../src/ai-v3/orchestration/conversation-state');
const {language,prepareLocationAuthority}=require('../src/ai-v3/services/location-authority.service');
const trace={conversation_id:randomUUID(),turn_id:randomUUID(),client_request_id:randomUUID()};
const config=getAiV3RuntimeConfig({AI_V3_ENABLED:'true',AI_V3_MODEL:'gpt-6-luna',AI_V3_REASONING_EFFORT:'medium',AI_V3_API_KEY:'unused-scripted-transport',AI_V3_REFERENCE_SECRET:'ab'.repeat(32)});
const evidenceRoot=process.env.V3_DIAGNOSTIC_TEST_DIRECTORY||require('node:os').tmpdir();

test('RED terminal allowlist preserves request correlation, clarification fields and public selectors',()=>{
 const logs=[],service=randomUUID();
 createEvents(e=>logs.push(e))('terminal_decision_received',{...trace,terminal_status:'recommendations',decision_branch:'native',decision_source:'model_terminal',
  clarification_missing_fields:[],selected_service_ids:[service],public_reason_codes:['quote_required'],
  raw_model:'PRIVATE_SENTINEL',prompt:'PRIVATE_SENTINEL',authorization:'PRIVATE_SENTINEL'});
 expect(logs).toHaveLength(1);expect(logs[0]).toMatchObject({client_request_id:trace.client_request_id,selected_service_ids:[service],clarification_missing_fields:[],public_reason_codes:['quote_required']});
 expect(JSON.stringify(logs)).not.toContain('PRIVATE_SENTINEL');
});
test.each(['unavailable','clarification'])('RED real terminal parser emits safe fields and request ID (%s)',async status=>{
 const logs=[],decision=status==='unavailable'?{status,clarification:null,recommendations:[]}:{status,clarification:{question:'Which city or district is this service needed in?',missing_fields:['location_ref'],options:[]},recommendations:[]};
 const run=createReasoningLoop({config,client:{createResponse:async()=>({status:'completed',output:[{type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:JSON.stringify(decision)}]}]})},dispatcher:{},
  getContext:async()=>({state:initialTaskState(),turn:{client_request_id:trace.client_request_id,structured_content:{context:null}},modelContext:{}}),emit:createEvents(e=>logs.push(e))});
 const result=await run({scope:trace,deadline:new Date(Date.now()+45000),signal:new AbortController().signal});
 expect(result.decision.status).toBe(status);
 expect(logs).toContainEqual(expect.objectContaining({event:'ai_v3.terminal_decision_received',client_request_id:trace.client_request_id,
  clarification_missing_fields:status==='clarification'?['location_ref']:[],selected_service_ids:[],public_reason_codes:[]}));
});
test('RED file sink persists safe terminal JSON independently of console and rejects unsafe destinations',()=>{
 const {createFileSink}=require('../src/ai-v3/observability/file-sink');
 const directory=fs.mkdtempSync(path.join(evidenceRoot,'safe-file-test-'));
 const sink=createFileSink({directory,filename:'terminal.jsonl',mode:'scripted_replay'});
 const info=jest.spyOn(console,'info').mockImplementation(()=>{throw Error('No stdout consumer');});
 try{createEvents(sink)('terminal_decision_received',{...trace,terminal_status:'unavailable',decision_branch:'native',decision_source:'model_terminal',
  selected_service_ids:[],clarification_missing_fields:[],public_reason_codes:[],prompt:'PRIVATE_SENTINEL',api_key:'PRIVATE_SENTINEL'});}finally{info.mockRestore();sink.close();}
 const raw=fs.readFileSync(path.join(directory,'terminal.jsonl'),'utf8'),saved=JSON.parse(raw);
 expect(saved).toMatchObject({mode:'scripted_replay',client_request_id:trace.client_request_id,terminal_status:'unavailable',selected_service_ids:[]});
 expect(raw).not.toContain('PRIVATE_SENTINEL');
 expect(()=>createFileSink({directory,filename:'../escaped.jsonl',mode:'scripted_replay'})).toThrow();
 expect(()=>createFileSink({directory,filename:'terminal.jsonl',mode:'scripted_replay'})).toThrow();
});
test('recorded first input deterministically stages conflict, without parser uncertain or active revocation',async()=>{
 const text='I need a plumber to repair a leaking kitchen tap in Parramatta NSW.';
 expect(language(text)).toMatchObject({uncertain:false,destinations:[['parramatta nsw']]});
 const result=await prepareLocationAuthority(initialTaskState(),{id:randomUUID(),sequence_no:1,body:text,structured_content:{context:null}},
  {catalog:{matchingPlaceLabel:async label=>label==='parramatta'?[{id:randomUUID(),city:'Parramatta',district:null,country_code:'AU'}]:[]},client:{},conversationId:trace.conversation_id});
 expect(result.revoke).toBe(false);expect(result.state.metadata.location_authority).toMatchObject({status:'pending',revision:0,kind:'conflict'});
});
test('unavailable contract does not permit an invented public reason field',()=>{
 const {decisionSchema}=require('../src/ai-v3/schemas/decision.schema');
 expect(decisionSchema.safeParse({status:'unavailable',clarification:null}).success).toBe(true);
 expect(decisionSchema.safeParse({status:'unavailable',clarification:null,reason_code:'LOCATION_UNAVAILABLE'}).success).toBe(false);
});
test('schema failure remains failed and logs its code without raw terminal content',async()=>{
 const logs=[];
 const run=createReasoningLoop({config,dispatcher:{},emit:createEvents(e=>logs.push(e)),
  client:{createResponse:async()=>({status:'completed',output:[{type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:JSON.stringify({status:'recommendations',clarification:null,recommendations:[],raw_model:'PRIVATE_SENTINEL'})}]}]})},
  getContext:async()=>({state:initialTaskState(),turn:{client_request_id:trace.client_request_id},modelContext:{}})});
 await expect(run({scope:trace,deadline:new Date(Date.now()+45000),signal:new AbortController().signal})).rejects.toMatchObject({code:'INVALID_MODEL_DECISION'});
 expect(logs.filter(e=>e.event==='ai_v3.terminal_decision_received')).toHaveLength(0);
 expect(logs.filter(e=>e.event==='ai_v3.terminal_decision_rejected')).toHaveLength(2);
 expect(logs).toContainEqual(expect.objectContaining({event:'ai_v3.turn_failed',code:'INVALID_MODEL_DECISION',client_request_id:trace.client_request_id}));
 expect(JSON.stringify(logs)).not.toContain('PRIVATE_SENTINEL');
});
test('recorded form-confirmation wording stages structured proof, overriding only its raw uncertain classification',async()=>{
 const text='Use this service location';expect(language(text).uncertain).toBe(true);
 const result=await prepareLocationAuthority(initialTaskState(),{id:randomUUID(),sequence_no:3,body:text,structured_content:{context:{location:{label:'Parramatta, NSW, Australia',latitude:-33.813984,longitude:151.002666,precision:'area_centre'}}}},
  {catalog:{matchingPlaceLabel:async()=>[]},client:{},conversationId:trace.conversation_id});
 expect(result.revoke).toBe(false);expect(result.state.metadata.location_authority).toMatchObject({status:'pending',revision:0,kind:'structured'});
});
