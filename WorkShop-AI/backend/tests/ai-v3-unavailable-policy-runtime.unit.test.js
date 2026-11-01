'use strict';
const {randomUUID}=require('node:crypto');
const {getAiV3RuntimeConfig}=require('../src/ai-v3/config/env');
const {createUnavailablePolicy,createOwnedUnavailablePolicy}=require('../src/ai-v3/services/unavailable-policy.service');
const {LEGACY_EVIDENCE_SQL}=require('../src/ai-v3/repositories/tool-event.repository');
const scope={user_id:randomUUID(),conversation_id:randomUUID(),turn_id:randomUUID(),task_revision:2};
const values={AI_V3_ENABLED:'true',AI_V3_MODEL:'gpt-6-luna',AI_V3_API_KEY:'unused-scripted-transport',AI_V3_REFERENCE_SECRET:'ab'.repeat(32)};
const options={scope};
function boundary(change={}){
 const queries=[];
 const row={conversation_id:scope.conversation_id,turn_id:scope.turn_id,task_revision:2,tool_name:'search_providers',status:'failed',result:{status:'error',error:{code:'TOOL_EXECUTION_FAILED'}}};
 const client={query:jest.fn(async(sql,args)=>{queries.push({sql,args});
  if(sql.includes('FROM users'))return {rows:[{id:scope.user_id,account_status:'active',roles:['customer']}]};
  if(sql.includes('FROM ai_conversations c JOIN ai_messages m'))return {rows:change.noTurn?[]:[{task_snapshot:{metadata:{revision:change.revision??2}}}]};
  if(sql===LEGACY_EVIDENCE_SQL)return {rows:[{...row,...change.event}]};throw Error('Unexpected SQL boundary');})};
 return {queries,policy:createOwnedUnavailablePolicy({transaction:work=>work(client)})};
}
test('feature flag is false by default, true only explicitly and rejects invalid configuration',()=>{
 expect(getAiV3RuntimeConfig(values).unavailablePolicyEnabled).toBe(false);
 expect(getAiV3RuntimeConfig({...values,AI_V3_UNAVAILABLE_POLICY_ENABLED:'true'}).unavailablePolicyEnabled).toBe(true);
 expect(getAiV3RuntimeConfig({...values,AI_V3_UNAVAILABLE_POLICY_ENABLED:'yes'}).valid).toBe(false);
});
test('trusted enforced policy can be constructed in production without a test-mode bypass',()=>{
 const previous=process.env.NODE_ENV;process.env.NODE_ENV='production';try{
  expect(createUnavailablePolicy({mode:'enforced',loadEvidence:async()=>({scope,retrieval_errors:[]})}).version).toBe('unavailable-policy-v1');
  expect(()=>createUnavailablePolicy({mode:'enforced'})).toThrow();
 }finally{process.env.NODE_ENV=previous;}
});
test('real owned Repository gates current processing turn, deadline, revision and active Customer',async()=>{
 const f=boundary();expect((await f.policy.assess('RETRIEVAL_FAILED',options)).supported).toBe(true);
 expect(f.queries[1].sql).toContain("m.processing_status='processing'");expect(f.queries[1].sql).toContain('clock_timestamp()');expect(f.queries[1].sql).toContain('FOR UPDATE OF c,m');
 expect(f.queries[1].args).toEqual([scope.conversation_id,scope.user_id,scope.turn_id]);
 expect(f.queries[2].args).toEqual([scope.conversation_id,scope.turn_id,scope.user_id]);
 expect(f.queries[2].sql).not.toContain('get_market_price_insights');
});
test.each([{revision:1},{noTurn:true},{event:{turn_id:randomUUID()}},{event:{conversation_id:randomUUID()}},{event:{task_revision:1}},
 {event:{status:'completed'}},{event:{result:{status:'ok'}}},{event:{tool_name:'get_market_price_insights'}},
 {event:{result:{status:'error',error:{code:'INVALID_REFERENCE'}}}}])('owned evidence boundary rejects foreign, stale and fabricated failure %#',async change=>{
 expect((await boundary(change).policy.assess('RETRIEVAL_FAILED',options)).supported).toBe(false);
});
test('standard Runtime injects policy only when the validated flag is enabled, including production',()=>{
 jest.isolateModules(()=>{
  const loops=[];
  jest.doMock('../src/ai-v3/orchestration/reasoning-loop',()=>({createReasoningLoop:options=>{loops.push(options);return async()=>{};}}));
  const {createAiV3Runtime}=require('../src/ai-v3'),{isUnavailablePolicy}=require('../src/ai-v3/services/unavailable-policy.service');
  const make=require('../src/ai-v3/config/env').getAiV3RuntimeConfig;
  const dependencies={responsesClient:{},transaction:async()=>{throw Error('No DB access during composition');}};
  createAiV3Runtime(make(values),dependencies);expect(loops.at(-1).unavailablePolicy).toBeNull();
  const previous=process.env.NODE_ENV;process.env.NODE_ENV='production';try{
   createAiV3Runtime(make({...values,AI_V3_UNAVAILABLE_POLICY_ENABLED:'true'}),dependencies);
   expect(isUnavailablePolicy(loops.at(-1).unavailablePolicy)).toBe(true);
  }finally{process.env.NODE_ENV=previous;}
  const ref=require('../src/ai-v3/config/models').REFERENCE_DEMO_SELECTION;
  createAiV3Runtime(make({...values,AI_V3_PROVIDER:ref.provider,AI_V3_MODEL:ref.model,AI_V3_REASONING_EFFORT:'low',GROQ_API_KEY:'unused-reference-test',AI_V3_UNAVAILABLE_POLICY_ENABLED:'true'}),dependencies);
  expect(loops.at(-1).unavailablePolicy).toBeNull();
 });
 jest.dontMock('../src/ai-v3/orchestration/reasoning-loop');
});
