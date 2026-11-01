'use strict';
const {randomUUID}=require('node:crypto');
const {createUnavailablePolicy,isUnavailablePolicy}=require('../src/ai-v3/services/unavailable-policy.service');
const scope={user_id:randomUUID(),conversation_id:randomUUID(),turn_id:randomUUID(),task_revision:2};
const facts=(changes={})=>({scope:{...scope},retrieval_errors:[],...changes});
const options=(changes={})=>({scope,structureFailures:0,groundingIssues:[],repairsUsed:0,toolBudgetExhausted:false,...changes});
const policy=f=>createUnavailablePolicy({mode:'diagnostic_proposal',loadEvidence:async()=>f});
test('legacy schema characterization: no cause is required for unavailable',()=>{
 expect(require('../src/ai-v3/schemas/decision.schema').decisionSchema.parse({status:'unavailable',clarification:null}).status).toBe('unavailable');
});
test('RED proposal rejects unavailable without a public reason',async()=>{
 expect((await policy(facts()).assess(null,options())).supported).toBe(false);
});
test('RED model claim cannot manufacture a retrieval failure',async()=>{
 expect((await policy(facts()).assess('RETRIEVAL_FAILED',options())).supported).toBe(false);
});
test('RED foreign evidence cannot validate a public reason',async()=>{
 const foreign=facts({scope:{...scope,user_id:randomUUID()},retrieval_errors:[{tool_name:'search_providers',code:'TOOL_EXECUTION_FAILED'}]});
 expect((await policy(foreign).assess('RETRIEVAL_FAILED',options())).supported).toBe(false);
});
test('a server-observed owned retrieval failure can support the bounded reason',async()=>{
 const owned=facts({retrieval_errors:[{tool_name:'search_providers',code:'TOOL_EXECUTION_FAILED'}]});
 expect((await policy(owned).assess('RETRIEVAL_FAILED',options())).supported).toBe(true);
});
test('RED unrecognized model reasons cannot become evidence',async()=>{
 expect((await policy(facts()).assess('AUSTRALIA_NOT_ALLOWED',options())).supported).toBe(false);
});
test('an unauthorized selector or malformed arguments cannot manufacture operational unavailability',async()=>{
 for(const code of ['CANDIDATE_REQUIRED','INVALID_TOOL_ARGUMENTS','INVALID_REFERENCE']){
  expect((await policy(facts({retrieval_errors:[{tool_name:'get_provider_details',code}]})).assess('RETRIEVAL_FAILED',options())).supported).toBe(false);
 }
});
test('proposal is disabled by default, branded and unavailable to production composition',()=>{
 expect(createUnavailablePolicy()).toBeNull();expect(isUnavailablePolicy({assess:()=>({supported:true})})).toBe(false);
 expect(isUnavailablePolicy(policy(facts()))).toBe(true);
 const previous=process.env.NODE_ENV;process.env.NODE_ENV='production';try{expect(()=>policy(facts())).toThrow();}finally{process.env.NODE_ENV=previous;}
});
test('split reference provider retains its original protocol even when given a policy',()=>{
 const {REFERENCE_DEMO_SELECTION}=require('../src/ai-v3/config/models');
 const cfg=require('../src/ai-v3/config/env').getAiV3RuntimeConfig({AI_V3_ENABLED:'true',AI_V3_PROVIDER:REFERENCE_DEMO_SELECTION.provider,AI_V3_MODEL:REFERENCE_DEMO_SELECTION.model,AI_V3_REASONING_EFFORT:'low',GROQ_API_KEY:'unused-reference-test-key',AI_V3_REFERENCE_SECRET:'ab'.repeat(32)});
 expect(cfg.valid).toBe(true);
 const {createReasoningLoop}=require('../src/ai-v3/orchestration/reasoning-loop');
 const dependencies={config:cfg,client:{},dispatcher:{},getContext:async()=>{throw Error('Never called');}};
 expect(()=>createReasoningLoop(dependencies)).not.toThrow();
 expect(()=>createReasoningLoop({...dependencies,unavailablePolicy:policy(facts())})).not.toThrow();
});
test('revision mismatch cannot validate a reason',async()=>{
 expect((await policy(facts({scope:{...scope,task_revision:1},retrieval_errors:[{tool_name:'get_provider_details',code:'TOOL_EXECUTION_FAILED'}]})).assess('RETRIEVAL_FAILED',options())).supported).toBe(false);
});
test('only actual grounding rejection codes support evidence validation failure',async()=>{
 expect((await policy(facts()).assess('EVIDENCE_VALIDATION_FAILED',options())).supported).toBe(false);
 expect((await policy(facts()).assess('EVIDENCE_VALIDATION_FAILED',options({groundingIssues:[{code:'FACTS_CHANGED',path:['recommendations',0]}]}))).supported).toBe(true);
 expect((await policy(facts()).assess('EVIDENCE_VALIDATION_FAILED',options({groundingIssues:[{code:'UNAVAILABLE_REASON_NOT_VERIFIED'}]}))).supported).toBe(false);
});
test('investigation limit requires actual budget state',async()=>{
 expect((await policy(facts()).assess('INVESTIGATION_LIMIT_REACHED',options())).supported).toBe(false);
 expect((await policy(facts()).assess('INVESTIGATION_LIMIT_REACHED',options({toolBudgetExhausted:true}))).supported).toBe(true);
});
test('format failure cannot be justified by the policy rejection itself',async()=>{
 expect((await policy(facts()).assess('DECISION_FORMAT_FAILED',options({repairsUsed:1}))).supported).toBe(false);
 expect((await policy(facts()).assess('DECISION_FORMAT_FAILED',options({structureFailures:1,repairsUsed:1}))).supported).toBe(true);
});
test('evidence loader error stays unverified',async()=>{
 const p=createUnavailablePolicy({mode:'diagnostic_proposal',loadEvidence:async()=>{throw Error('PRIVATE_SENTINEL');}});
 const result=await p.assess('RETRIEVAL_FAILED',options());expect(result.supported).toBe(false);expect(JSON.stringify(result)).not.toContain('PRIVATE_SENTINEL');
});
test('strict schema augmentation is immutable and applies to native and all Pricing branches',()=>{
 const {responsesSchema,decisionSchema}=require('../src/ai-v3/schemas/decision.schema'),{recommendationDecisionSchema}=require('../src/ai-v3/schemas/recommendation-decision.schema');
 const p=policy(facts()),base=responsesSchema(recommendationDecisionSchema),copy=structuredClone(base);
 expect(p.outputSchema(base,false).required).toContain('unavailable_reason');expect(base).toEqual(copy);
 const wrapper={type:'object',properties:{decision:{anyOf:[base,responsesSchema(decisionSchema)]}},required:['decision'],additionalProperties:false};
 expect(p.outputSchema(wrapper,true).properties.decision.anyOf.every(branch=>branch.required.includes('unavailable_reason'))).toBe(true);
 expect(p.extract({status:'unavailable',clarification:null,recommendations:[],unavailable_reason:null},false).terminal).toEqual({status:'unavailable',clarification:null,recommendations:[]});
 expect(()=>p.extract({status:'unavailable',clarification:null,recommendations:[]},false)).toThrow();
});
function loopHarness(decisions,extra={}){
 const {createReasoningLoop}=require('../src/ai-v3/orchestration/reasoning-loop'),{initialTaskState}=require('../src/ai-v3/orchestration/conversation-state');
 const cfg=require('../src/ai-v3/config/env').getAiV3RuntimeConfig({AI_V3_ENABLED:'true',AI_V3_MODEL:'gpt-6-luna',AI_V3_REASONING_EFFORT:'medium',AI_V3_API_KEY:'unused-scripted-transport',AI_V3_REFERENCE_SECRET:'ab'.repeat(32)});
 const s={...scope,task_revision:0},requests=[],events=[];
 const p=createUnavailablePolicy({mode:'diagnostic_proposal',loadEvidence:async()=>facts({scope:s,...extra})});
 const run=createReasoningLoop({config:cfg,unavailablePolicy:p,dispatcher:{},getContext:async()=>({state:initialTaskState(),turn:{body:'I need a plumber.',client_request_id:randomUUID()},modelContext:{}}),
  client:{createResponse:async request=>{const decision=decisions[Math.min(requests.length,decisions.length-1)];requests.push(request);return {status:'completed',output:[{type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:JSON.stringify(decision)}]}]};}},emit:(name,data)=>events.push({name,data})});
 return {requests,events,run:()=>run({scope:s,deadline:new Date(Date.now()+45000),signal:new AbortController().signal})};
}
const unavailable={status:'unavailable',clarification:null,recommendations:[],unavailable_reason:null};
const clarification={status:'clarification',clarification:{question:'Which city or district is this service needed in?',missing_fields:['location_ref'],options:[]},recommendations:[],unavailable_reason:null};
test('unsupported unavailable receives one terminal-only shared repair, never a forced recommendation',async()=>{
 const h=loopHarness([unavailable,clarification]);const out=await h.run();expect(out.decision.status).toBe('clarification');expect(h.requests).toHaveLength(2);
 expect(h.requests[1].mode).toBe('terminal');expect(h.requests[1].tools).toBeUndefined();expect(h.events.filter(e=>e.name==='unavailable_policy_repair_requested')).toHaveLength(1);
});
test('repeated unsupported unavailable fails closed without a third call',async()=>{
 const h=loopHarness([unavailable]);await expect(h.run()).rejects.toMatchObject({code:'UNAVAILABLE_REASON_NOT_VERIFIED'});expect(h.requests).toHaveLength(2);
});
test('schema repair and unavailable repair share the existing single budget',async()=>{
 const h=loopHarness([{},unavailable,clarification]);await expect(h.run()).rejects.toMatchObject({code:'UNAVAILABLE_REASON_NOT_VERIFIED'});expect(h.requests).toHaveLength(2);
});
test('an unsupported reason repair cannot mint a format failure as its own evidence',async()=>{
 const h=loopHarness([unavailable,{...unavailable,unavailable_reason:'DECISION_FORMAT_FAILED'}]);await expect(h.run()).rejects.toMatchObject({code:'UNAVAILABLE_REASON_NOT_VERIFIED'});expect(h.requests).toHaveLength(2);
});
test('owned failed retrieval allows a reason without rewriting the terminal',async()=>{
 const h=loopHarness([{...unavailable,unavailable_reason:'RETRIEVAL_FAILED'}],{retrieval_errors:[{tool_name:'search_providers',code:'TOOL_EXECUTION_FAILED'}]});
 const out=await h.run();expect(out.decision.status).toBe('unavailable');expect(h.requests).toHaveLength(1);expect(h.events).toContainEqual(expect.objectContaining({name:'unavailable_policy_accepted',data:expect.objectContaining({unavailable_reason_verified:true})}));
});
test('repaired non-unavailable decision must still pass complete strict schema',async()=>{
 const h=loopHarness([unavailable,{...clarification,unavailable_reason:'RETRIEVAL_FAILED'}]);await expect(h.run()).rejects.toMatchObject({code:'INVALID_MODEL_DECISION'});expect(h.requests).toHaveLength(2);
});
