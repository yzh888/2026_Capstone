const {randomUUID}=require('node:crypto');
const {fixture,card,publicResponse}=require('./helpers/v3-context-fixtures');
const {createContextBuilder}=require('../src/ai-v3/llm/context-builder');
const {loadEvidenceLedger}=require('../src/ai-v3/orchestration/evidence-ledger');
const {createToolEventRepository}=require('../src/ai-v3/repositories/tool-event.repository');
const {validateGrounding}=require('../src/ai-v3/services/grounding.service');
const {publicResponseSchema}=require('../src/ai-v3/schemas/public-response.schema');
function history(f,response,sequence='2'){return {id:randomUUID(),conversation_id:f.ids.conversation,role:'assistant',sequence_no:sequence,structured_content:response};}
async function context(f){return createContextBuilder({transaction:fn=>fn(f.client),locationService:f.ctx.locationService})(f.ctx.scope);}
test('RED validated prior recommendation pairs retain exact order and historical revision only',async()=>{
  const f=fixture(),cards=[card(1),card(2)],response=publicResponse(cards,1);publicResponseSchema.parse(response);f.history.push(history(f,response));
  const {modelContext}=await context(f),item=modelContext.recent_conversation.find(m=>m.role==='assistant');
  expect(item?.decision).toEqual({status:'recommendations',clarification:null,historical:true,authoritative:false,task_revision:1,recommendations:cards.map(c=>({provider_id:c.provider_id,service_id:c.service_id,rank:c.rank}))});
  const wire=JSON.stringify(modelContext);for(const secret of ['TEST-SIGNED-REFERENCE',cards[0].evidence_ids[0],cards[0].rationales[0].evidence_ids[0],cards[0].service.description,'source_refs','expires_at','reference_price'])expect(wire).not.toContain(secret);
});
test.each([true,false])('RED historical description present=%s remains compatible and undisclosed',async present=>{
  const f=fixture(),c=card();if(!present)delete c.service.description;const r=publicResponse([c]);f.history.push(history(f,r));
  expect((await context(f)).modelContext.recent_conversation.at(-1).decision).toMatchObject({historical:true,authoritative:false,recommendations:[{provider_id:c.provider_id,service_id:c.service_id}]});
});
test.each(['clarification','unavailable','no_match','malformed'])('handles historical %s without importing unchecked prose',async status=>{
  const f=fixture();let r=status==='no_match'?publicResponse([]):{status,clarification:status==='clarification'?{question:'What specific requirements do you have?',missing_fields:['needs'],options:[]}:null,message:status==='clarification'?'Please answer the task question to continue.':'AI assistance is unavailable. You can use manual search.',next_action:status==='clarification'?'answer_clarification':'manual_search',task_revision:1,metadata:{prompt_version:null,schema_version:'ai-v3-phase3-decision-v1'}};
  if(status==='malformed')r={status:'recommendations',recommendations:[{provider_id:'not-an-id'}],private_token:'DO-NOT-EXPOSE'};
  f.history.push(history(f,r));const items=(await context(f)).modelContext.recent_conversation;
  if(status==='malformed'){expect(items.every(m=>m.role==='user')).toBe(true);expect(JSON.stringify(items)).not.toContain('DO-NOT-EXPOSE');}
  else expect(items.at(-1).decision.status).toBe(status);
});
test('rejects malformed nested card, unknown private fields and invalid order rather than projecting IDs',async()=>{
  for(const mutate of [c=>{delete c.service.reference_price;},c=>{c.private_token='PRIVATE';},c=>{c.rank=2;}]){
    const f=fixture(),c=card();mutate(c);f.history.push(history(f,publicResponse([c])));expect((await context(f)).modelContext.recent_conversation.every(m=>m.role==='user')).toBe(true);
  }
});
test('legacy model metadata is stripped without exposing it or mutating the saved response',async()=>{
  const f=fixture(),response=publicResponse([card()]);response.metadata.model='PRIVATE-MODEL';f.history.push(history(f,response));
  const ctx=(await context(f)).modelContext;expect(ctx.recent_conversation.at(-1).decision.status).toBe('recommendations');
  expect(JSON.stringify(ctx)).not.toContain('PRIVATE-MODEL');expect(response.metadata.model).toBe('PRIVATE-MODEL');
});
test('context projection still requires an active owned customer turn',async()=>{
  const f=fixture();f.ctx.scope.user_id=randomUUID();await expect(context(f)).rejects.toMatchObject({code:'AUTHENTICATION_REQUIRED'});
  const g=fixture();g.ctx.scope.conversation_id=randomUUID();await expect(context(g)).rejects.toMatchObject({code:'TURN_NOT_ACTIVE'});
});
test('bounded history cannot turn valid historical identities into current-turn candidates',async()=>{
  const f=fixture(),c=card();f.history.push(history(f,publicResponse([c])));
  f.events.push({conversation_id:f.ids.conversation,turn_id:f.ids.first,status:'completed',result:{historical_marker:'MUST-NOT-BE-LOADED'}});
  const repository=createToolEventRepository(),ledger=await loadEvidenceLedger(f.ctx.scope,repository,f.client);
  expect(ledger.candidates.size).toBe(0);expect(ledger.facts.size).toBe(0);
  const selection={status:'recommendations',clarification:null,recommendations:[{provider_id:c.provider_id,service_id:c.service_id,rationales:[{need_id:'basic_service',relation:'possible_fit',evidence_ids:c.rationales[0].evidence_ids}],caveat_codes:[]}]};
  try{validateGrounding(selection,{scope:f.ctx.scope,state:f.state,ledger});throw Error('Should reject');}catch(e){expect(e.code).toBe('RECOMMENDATION_GROUNDING_FAILED');expect(e.issues).toContainEqual({code:'CANDIDATE_REQUIRED',path:['recommendations',0]});}
  const query=f.calls.find(q=>q.sql.includes('FROM ai_tool_events'));expect(query.p).toEqual([f.ids.conversation,f.ids.current,f.ids.owner]);expect(query.sql).toContain('turn_id=$2');expect(query.sql).toContain('c.user_id=$3');
});
test('a current candidate still requires current details; historical pairs cannot supply detail evidence',async()=>{
  const f=fixture(),c=card(),ledger={context:f.ctx.scope,results:[],facts:new Map(),candidates:new Map([[c.provider_id+':'+c.service_id,{provider_id:c.provider_id,service:{provider_id:c.provider_id,service_id:c.service_id}}]])};
  const decision={status:'recommendations',clarification:null,recommendations:[{provider_id:c.provider_id,service_id:c.service_id,rationales:[{need_id:'basic_service',relation:'possible_fit',evidence_ids:c.rationales[0].evidence_ids}],caveat_codes:[]}]};
  try{validateGrounding(decision,{scope:f.ctx.scope,state:f.state,ledger});throw Error('Should reject');}catch(e){expect(e.issues).toContainEqual({code:'DETAIL_EVIDENCE_REQUIRED',path:['recommendations',0]});}
});
test('RED bounded valid historical no_match has no current no-match authority',async()=>{
  const f=fixture();for(let i=0;i<30;i++)f.history.push(history(f,publicResponse([]),String(i+2)));f.ctx.turn.sequence_no='50';f.messages[1].sequence_no='50';
  const ctx=(await context(f)).modelContext;expect(ctx.recent_conversation).toHaveLength(12);expect(Buffer.byteLength(JSON.stringify(ctx))).toBeLessThan(50000);
  expect(ctx.recent_conversation.every(m=>m.decision.historical===true&&m.decision.authoritative===false)).toBe(true);
});
