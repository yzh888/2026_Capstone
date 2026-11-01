'use strict';
const {fixture,response}=require('./pricing/d3b2-fixture');
const {createReasoningLoop}=require('../src/ai-v3/orchestration/reasoning-loop');
const {createOwnedUnavailablePolicy}=require('../src/ai-v3/services/unavailable-policy.service');
const unavailable={status:'unavailable',clarification:null,recommendations:[],unavailable_reason:null};
async function setup(repeated=false){
 const f=await fixture({production:false}),events=[];
 const policy=createOwnedUnavailablePolicy({transaction:f.transaction});
 f.runtime.runTurn=createReasoningLoop({config:f.config,client:f.model,dispatcher:f.legacyDispatcher,getContext:f.getContext,
  pricingIntegration:f.integration,unavailablePolicy:policy,validateDecision:async()=>{throw Error('This Pricing-only test cannot publish provider cards');},emit:(name,data)=>events.push({name,data})});
 f.successfulModel();const original=f.model.createResponse.getMockImplementation();let rejected=false;
 f.model.createResponse.mockImplementation(async request=>{
  const out=await original(request);if(out.output[0].type!=='message')return out;
  if(!rejected||repeated){rejected=true;return response(unavailable);}
  const decision=JSON.parse(out.output[0].content[0].text).decision;return response({...decision,unavailable_reason:null});
 });return {f,events};
}
test('Pricing tool then policy repair passes real Pricing finalization, persists and restores current response',async()=>{
 const {f,events}=await setup(),out=await f.submit();
 expect(out.status).toBe('completed');expect(out.response.status).toBe('pricing_analysis');expect(f.shared.rows.some(r=>r.tool_name==='get_market_price_insights'&&r.status==='completed')).toBe(true);
 expect(f.db.turn.processing_status).toBe('completed');expect(f.db.assistants).toHaveLength(1);
 expect(f.db.turn.execution_metadata.prompt_version).toContain('unavailable-policy-v1');expect(f.db.turn.execution_metadata.decision_schema_version).toContain('unavailable-policy-v1');
 expect(f.db.assistants[0].structured_content).not.toHaveProperty('unavailable_reason');
 expect(events.filter(e=>e.name==='unavailable_policy_rejected')).toHaveLength(1);expect(events.filter(e=>e.name==='unavailable_policy_repair_requested')).toHaveLength(1);
 const page=await f.service.get(f.scope.user_id,f.scope.conversation_id,{limit:100});
 expect(page.messages.some(m=>m.role==='assistant'&&m.response?.status==='pricing_analysis')).toBe(true);
});
test('repeated unsupported unavailable is terminal failed, publishes no assistant and preserves revision',async()=>{
 const {f,events}=await setup(true),revision=f.db.conversation.state_revision;
 await expect(f.submit()).rejects.toMatchObject({code:'AI_V3_UNAVAILABLE'});
 expect(f.db.turn.processing_status).toBe('failed');expect(f.db.assistants).toHaveLength(0);expect(f.db.conversation.state_revision).toBe(revision);
 expect(f.db.turn.execution_metadata.stop_code).toBe('UNAVAILABLE_REASON_NOT_VERIFIED');
 expect(events.filter(e=>e.name==='unavailable_policy_repair_requested')).toHaveLength(1);
});
test('without policy, Pricing retains existing completed unavailable behavior',async()=>{
 const f=await fixture({production:false});f.model.createResponse.mockResolvedValue(response({status:'unavailable',clarification:null}));
 const out=await f.submit();expect(out.status).toBe('completed');expect(out.response.status).toBe('unavailable');expect(f.model.createResponse).toHaveBeenCalledTimes(1);
});
