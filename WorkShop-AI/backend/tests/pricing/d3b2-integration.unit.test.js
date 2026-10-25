'use strict';
// The runtime factory is tested without importing HTTP authentication/env startup.
// Keep the inherited dotenv/DB/network guards intact.
jest.mock('../../src/ai-v3/http/routes',()=>({createRouter:()=>Object.freeze({})}));
const {fixture,response,call,systemInstructions,SQL,PUBLIC_LISTING_SQL,uuid,clone}=require('./d3b2-fixture');
const {createPricingIntegration,isPricingIntegration}=require('../../src/ai-v3/services/pricing-runtime-integration');
const {createReasoningLoop}=require('../../src/ai-v3/orchestration/reasoning-loop');
const {createConversationService}=require('../../src/ai-v3/services/conversation.service');
const {nativeTools}=require('../../src/ai-v3/llm/context-builder');
const {registry}=require('../../src/ai-v3/tools/registry');
const {requestHash}=require('../../src/ai-v3/orchestration/conversation-state');
const {loadEvidenceLedger}=require('../../src/ai-v3/orchestration/evidence-ledger');
const {validateToolResult}=require('../../src/ai-v3/schemas/tool-results.schemas');
const {publicResponseSchema}=require('../../src/ai-v3/schemas/public-response.schema');
const {pricingPublicResponseSchema}=require('../../src/ai-v3/services/pricing-response-mapper');
const {decisionSchema,responsesSchema}=require('../../src/ai-v3/schemas/decision.schema');
const {recommendationDecisionSchema}=require('../../src/ai-v3/schemas/recommendation-decision.schema');
test('default factory is disabled and arbitrary objects are not trusted instances',()=>{
  expect(createPricingIntegration()).toBeNull();expect(isPricingIntegration({mode:'offline_mock',enabled:true})).toBe(false);
});
test('production cannot construct the internal test seam even with dependencies',()=>{
  const old=process.env.NODE_ENV;process.env.NODE_ENV='production';
  try{expect(()=>createPricingIntegration({mode:'offline_mock'})).toThrow();}finally{process.env.NODE_ENV=old;}
});
test('legacy request sees exactly original tools, prompt, output schema and request hash',async()=>{
  const h=await fixture({enabled:false});h.model.createResponse.mockResolvedValue(response({status:'unavailable',clarification:null},false));
  const out=await h.submit();expect(out.response.status).toBe('unavailable');
  const request=h.model.createResponse.mock.calls[0][0];
  expect(request.tools).toEqual(nativeTools());expect(request.tools).toHaveLength(6);
  expect(request.instructions).toBe(systemInstructions);expect(request.outputSchema).toEqual(responsesSchema(recommendationDecisionSchema));
  expect(h.db.turn.request_hash).toBe(requestHash(h.body));expect(h.db.turn.execution_metadata.pricing_contract).toBeUndefined();
  const before=h.model.createResponse.mock.calls.length;await h.submit();expect(h.model.createResponse).toHaveBeenCalledTimes(before);
});
test('Pricing guidance commits supported resolved destination through existing tools without repeating the city',async()=>{
 const h=await fixture();h.successfulModel();await h.submit();
 const instructions=h.model.createResponse.mock.calls[0][0].instructions;
 expect(instructions).toContain('task.location_selection to the observed location_id');
 expect(instructions).toContain('task.category_ids to the supported category IDs');
 expect(instructions).toContain('check accepted=true');
 expect(instructions).toContain('Do not ask the user to repeat that same city');
 expect(instructions).toContain('Resolver output alone grants no authority');
});

test('a price question without enrolled admission stays on six tools; wording cannot grant Pricing',async()=>{
  const h=await fixture({enabled:false});h.body.text='How much does a plumber usually charge in Synthetic City?';
  h.model.createResponse.mockResolvedValue(response({status:'unavailable',clarification:null},false));
  await h.submit();
  const request=h.model.createResponse.mock.calls[0][0];
  expect(request.tools.map(t=>t.name)).toEqual(nativeTools().map(t=>t.name));
  expect(request.instructions).not.toContain('PRICING CONTRACT');
  expect(h.db.turn.execution_metadata.pricing_contract).toBeUndefined();
  expect(h.shared.toolCalls).toBe(0);
});

test.each([[undefined,true,false],['pricing-product-v2',false,false],['pricing-product-v2',true,true]])(
  'v2 session admission requires both contract %s and enrollment %s',async(version,enrolled,expected)=>{
    const h=await fixture();h.settings.enabled=enrolled;
    const integration=createPricingIntegration({...h.deps,productFinalizer:{responseVersion:'pricing-product-v2',prepare:async()=>{},validate:async()=>{}}});
    const ticket=await integration.admitRequest(h.scope,h.client(),{...(version?{pricing_response_version:version}:{})});
    expect(Boolean(ticket)).toBe(expected);
  });

// Scripted transport exercises registered Backend dispatch/finalization only;
// these assertions do not assert real-model intent recognition.
test.each([false,true])('approved Pricing dispatch produces a v2 package clarification or grounded reference (selected=%s)',async selected=>{
  const h=await fixture({production:false}),comparison=clone(h.h.input.context.comparison);
  const config={configuration_version:'pricing-source-configuration-v3',catalogue_version:'synthetic-unit-catalogue',
    policy:clone(h.h.input.policy.value),packages:[{id:'synthetic.standard-job',category_id:comparison.category_id,
      details:{schema_version:'provider-price-declaration-v1',currency:comparison.currency,basis:comparison.basis,scope:comparison.scope}}],
    allowed_provenance:['provider_declared','independently_verified']};
  if(!selected){h.h.input.context.comparison=null;const {seal,noBatch}=require('./helpers');seal(noBatch(h.h.input));}
  h.body.text='How much does a plumber normally cost in my area?';
  if(selected)h.body.pricing_selection={package_id:'synthetic.standard-job'};
  h.successfulModel();const out=await h.submit();
  expect(h.shared.toolCalls).toBe(1);expect(h.shared.rows[0].tool_name).toBe('get_market_price_insights');
  expect(out.response.status).toBe('pricing_analysis');
  const result=require('../../src/pricing/analysis').analyzeComparablePrices(h.h.input);
  const finalizer=require('../../src/ai-v3/services/pricing-extended-response').createExtendedFinalizer({
    loadSelection:async()=>selected?h.body.pricing_selection:undefined,
    loadAuthority:async()=>({context:h.h.input.context,deadline_at:out.response.pricing.expires_at}),
    registry:{resolve:async()=>config},sourceAdapter:{},clock:h.clock,
  });
  const dto=await finalizer.prepare(out.response,h.scope,h.client(),result);
  expect(dto.scope_choice.status).toBe(selected?'confirmed':'required');
  if(selected){expect(dto.pricing.statistics).not.toBeNull();expect(dto.message).toContain('median');}
  else{expect(dto.pricing.statistics).toBeNull();expect(dto.scope_choice.options.map(p=>p.id)).toEqual(['synthetic.standard-job']);}
});
test('capable session uses existing conversation owner for full durable negative path',async()=>{
  const h=await fixture();h.successfulModel();const before=clone(h.owned.state),out=await h.submit();
  expect(out.response.status).toBe('pricing_analysis');expect(out.response.pricing.statistics).toBeNull();
  expect(out.response.pricing.reasons).toContain('SOURCE_PROVENANCE_UNVERIFIED');
  expect(out.response.metadata.schema_version).toBe('ai-v3-pricing-response-v1a');
  expect(h.model.createResponse.mock.calls[0][0].tools).toHaveLength(7);
  expect(h.model.createResponse.mock.calls[0][0].instructions).toContain('Tools are exactly the seven');
  expect(h.model.createResponse.mock.calls[0][0].instructions).not.toContain('Tools are exactly the six');
  expect(h.model.createResponse.mock.calls[0][0].tools.slice(0,6)).toEqual(nativeTools());
  expect(h.shared.toolCalls).toBe(1);expect(h.shared.rows[0].status).toBe('completed');
  expect(h.shared.rows[0].result.original_capture).toBeDefined();
  expect(h.messages.insertAssistant).toHaveBeenCalledTimes(1);expect(h.db.turn.processing_status).toBe('completed');
  expect(h.db.conversation.task_state).toEqual(before);
  const source=h.log.filter(x=>x.text===PUBLIC_LISTING_SQL);expect(source).toHaveLength(2);
  const first=h.log.findIndex(x=>x.text===PUBLIC_LISTING_SQL),reserve=h.log.findIndex(x=>x.text===SQL.reserve);
  expect(h.log.slice(reserve+1,first).some(x=>x.kind==='commit')).toBe(true);
  const assistant=h.log.find(x=>x.kind==='assistant'),state=h.log.find(x=>x.kind==='state');
  expect(source[1].client).toBe(assistant.client);expect(state.client).toBe(assistant.client);
  expect(h.log.filter(x=>x.kind==='finish'&&x.status==='completed')[0].client).toBe(assistant.client);
  const text=JSON.stringify(out);expect(text).not.toMatch(/original_capture|capture_digest|source_leaf_digest|provider_user_id/);
  expect(h.legacyDispatcher.dispatch).not.toHaveBeenCalled();
});

describe('capability and compatibility gates',()=>{
  test('arbitrary HTTP headers/body capability and hidden model call cannot enable Pricing',async()=>{
    const h=await fixture({enabled:false});
    h.model.createResponse.mockResolvedValueOnce(call()).mockResolvedValue(response({status:'unavailable',clarification:null},false));
    const {createController}=require('../../src/ai-v3/http/controller');
    const res={status:jest.fn().mockReturnThis(),json:jest.fn()};
    await createController(h.service).submit({auth:{userId:h.scope.user_id},params:{id:h.scope.conversation_id},body:h.body,
      headers:{'x-pricing-capability':'pricing-analysis-v1a'}},res);
    expect(h.shared.rows).toHaveLength(0);expect(h.shared.toolCalls).toBe(0);
    expect(h.model.createResponse.mock.calls[0][0].tools).toHaveLength(6);
    expect(h.legacyDispatcher.dispatch).not.toHaveBeenCalled();
    const rejected=JSON.stringify(h.model.createResponse.mock.calls[1][0].input);
    expect(rejected).toContain('UNKNOWN_TOOL');
    await expect(h.service.submit(h.scope.user_id,h.scope.conversation_id,{...h.body,capability:'pricing-analysis-v1a'})).rejects.toMatchObject({code:'INVALID_AI_INPUT'});
  });
  test.each(['foreign_owner','rollout','version','extra'])('invalid trusted grant %s fails closed before the model',async kind=>{
    const h=await fixture(),grant=clone(h.grant);
    if(kind==='foreign_owner')grant.user_id=uuid(9999);
    if(kind==='rollout')grant.rollout='production';
    if(kind==='version')grant.response_version='unknown';
    if(kind==='extra')grant.client_assertion=true;
    h.admissionProvider.resolve.mockResolvedValue(grant);
    await expect(h.submit()).rejects.toMatchObject({code:'PRICING_CAPABILITY_REQUIRED'});
    expect(h.model.createResponse).not.toHaveBeenCalled();expect(h.shared.rows).toHaveLength(0);
  });
  test('transaction owner mismatch is rejected at the existing conversation composition',async()=>{
    const h=await fixture();
    expect(()=>createConversationService({config:h.config,runtime:h.runtime,transaction:async f=>f(h.client())})).toThrow('transaction owner');
  });
  test('strict capability-scoped terminal wrapper rejects authored amounts and unobserved selectors',async()=>{
    const h=await fixture(),decision={schema_version:'ai-v3-pricing-decision-v1a',status:'pricing_analysis',insight_ref:uuid(9999)};
    expect(()=>h.integration.parseTerminal({decision:{...decision,median_minor:'100'}})).toThrow();
    expect(()=>h.integration.parseTerminal({...decision})).toThrow();
    expect(decisionSchema.safeParse(decision).success).toBe(false);
    expect(publicResponseSchema.safeParse({status:'pricing_analysis'}).success).toBe(false);
    h.model.createResponse.mockResolvedValue(response(decision));
    await expect(h.submit()).rejects.toMatchObject({code:'AI_V3_UNAVAILABLE'});
    expect(h.db.assistants).toHaveLength(0);
  });
  test('a Pricing capability does not require a Pricing call on every turn',async()=>{
    const h=await fixture();h.model.createResponse.mockResolvedValue(response({status:'unavailable',clarification:null}));
    expect((await h.submit()).response.status).toBe('unavailable');expect(h.shared.toolCalls).toBe(0);
  });
  test('versioned Pricing replay creates neither another model request, acquisition nor assistant',async()=>{
    const h=await fixture();h.successfulModel();const first=await h.submit(),calls=h.model.createResponse.mock.calls.length;
    const queries=h.log.filter(x=>x.text===PUBLIC_LISTING_SQL).length;
    expect(await h.submit()).toEqual(first);expect(h.model.createResponse).toHaveBeenCalledTimes(calls);
    expect(h.log.filter(x=>x.text===PUBLIC_LISTING_SQL)).toHaveLength(queries);expect(h.db.assistants).toHaveLength(1);
  });
  test.each(['revoked','changed_grant','legacy_to_pricing'])('contract change %s gives compatibility conflict without reinterpretation',async kind=>{
    const h=await fixture({enabled:kind!=='legacy_to_pricing'});
    if(kind==='legacy_to_pricing')h.model.createResponse.mockResolvedValue(response({status:'unavailable',clarification:null},false));
    else h.successfulModel();
    await h.submit();const count=h.model.createResponse.mock.calls.length;
    if(kind==='revoked')h.settings.enabled=false;
    if(kind==='changed_grant')h.grant.grant_id=requestHash('another grant');
    if(kind==='legacy_to_pricing')h.settings.enabled=true;
    await expect(h.submit()).rejects.toMatchObject({code:'PRICING_COMPATIBILITY_CONFLICT'});
    expect(h.model.createResponse).toHaveBeenCalledTimes(count);expect(h.db.assistants).toHaveLength(1);
  });
  test('owned versioned history is strict and historical; revoked client cannot read Pricing DTO',async()=>{
    const h=await fixture();h.successfulModel();await h.submit();
    const history=await h.service.get(h.scope.user_id,h.scope.conversation_id);
    expect(history.messages.at(-1)).toMatchObject({historical:true,authoritative:false,response:{status:'pricing_analysis'}});
    expect(JSON.stringify(history)).not.toMatch(/original_capture|capture_digest|source_leaf_digest|pricing_contract/);
    h.settings.enabled=false;
    await expect(h.service.get(h.scope.user_id,h.scope.conversation_id)).rejects.toMatchObject({code:'PRICING_COMPATIBILITY_CONFLICT'});
  });
  test.each(['storage','unknown_status','malformed_pricing'])('unchecked saved %s object never falls through publicly',async kind=>{
    const h=await fixture({enabled:false});
    h.db.assistants.push({id:uuid(9998),role:'assistant',turn_id:h.scope.turn_id,sequence_no:'4',
      structured_content:kind==='storage'?{storage_version:'pricing-event-source-record-v1',original_capture:{secret:'DO_NOT_EXPOSE'}}
        :kind==='unknown_status'?{status:'future',capture:'DO_NOT_EXPOSE'}:{status:'pricing_analysis',original_capture:'DO_NOT_EXPOSE'}});
    await expect(h.service.get(h.scope.user_id,h.scope.conversation_id)).rejects.toBeDefined();
  });
});
describe('durable Pricing dispatch uses no staging attempt map',()=>{
  test('same-call replay, argument rejection and different-ID denial do not reacquire',async()=>{
    const h=await fixture(),s=await h.start(),scope={...s.scope,call_id:'durable'};
    const first=await h.integration.dispatch({},scope,s.ticket,s.runtime);expect(first.insight_ref).toBeDefined();
    expect(await h.integration.dispatch({},scope,s.ticket,s.runtime)).toEqual(first);
    expect((await h.integration.dispatch({amount:'1'},scope,s.ticket,s.runtime)).code).toBe('INVALID_TOOL_ARGUMENTS');
    expect((await h.integration.dispatch({},{...scope,call_id:'different'},s.ticket,s.runtime)).code).toBe('PRICING_ALREADY_EVALUATED');
    expect(h.log.filter(x=>x.text===PUBLIC_LISTING_SQL)).toHaveLength(1);expect(h.shared.toolCalls).toBe(1);
  });
  test('changed persisted arguments on existing call ID conflict',async()=>{
    const h=await fixture(),s=await h.start(),scope={...s.scope,call_id:'changed'};
    await h.integration.dispatch({},scope,s.ticket,s.runtime);
    h.shared.rows[0].arguments.analysis_context_hash=requestHash('changed');
    expect((await h.integration.dispatch({},scope,s.ticket,s.runtime)).code).toBe('TOOL_CALL_CONFLICT');
  });
  test.each(['processing','failed','interrupted'])('%s attempts remain counted and deny new acquisition',async status=>{
    const h=await fixture(),s=await h.start();
    const {createPricingDurableAdmission}=require('../../src/ai-v3/services/pricing-durable-admission.service');
    const {createPricingEventRepository}=require('../../src/ai-v3/repositories/pricing-event.repository');
    const repository=createPricingEventRepository({...h.deps,authorityProvider:h.authorityProvider});
    const admitted=await createPricingDurableAdmission({mode:'offline_mock',clock:h.clock,transaction:h.transaction,repository}).admit(s.scope,'prior',s.runtime);
    if(status!=='processing')await h.transaction(c=>repository.bind(s.scope,s.runtime).completeError(admitted.event.id,status==='failed'?'PRICING_SOURCE_INVALID':'PRICING_INTERRUPTED',c));
    const out=await h.integration.dispatch({},{...s.scope,call_id:'new_id'},s.ticket,s.runtime);
    expect(out.code).toBe('PRICING_ALREADY_EVALUATED');expect(h.shared.toolCalls).toBe(1);
    expect(h.log.filter(x=>x.text===PUBLIC_LISTING_SQL)).toHaveLength(0);
  });
  test('shared twenty-call cap survives integration',async()=>{
    const h=await fixture(),s=await h.start();h.shared.toolCalls=20;
    expect((await h.integration.dispatch({},{...s.scope,call_id:'cap'},s.ticket,s.runtime)).code).toBe('TOOL_CALL_LIMIT');
    expect(h.shared.rows).toHaveLength(0);
  });
  test('source failure persists sanitized error and never retries',async()=>{
    const h=await fixture(),s=await h.start();h.shared.overrides.set(PUBLIC_LISTING_SQL,()=>{throw Error('PRIVATE SQL password and rows');});
    const out=await h.integration.dispatch({},{...s.scope,call_id:'failure'},s.ticket,s.runtime);
    expect(out.status).toBe('unavailable');expect(JSON.stringify(out)).not.toMatch(/PRIVATE|password|original_capture/);
    expect(h.shared.rows[0].status).toBe('failed');
    await h.integration.dispatch({},{...s.scope,call_id:'failure_retry'},s.ticket,s.runtime);
    expect(h.log.filter(x=>x.text===PUBLIC_LISTING_SQL)).toHaveLength(1);expect(h.shared.toolCalls).toBe(1);
  });
  test('pre-cancellation performs no reservation or acquisition',async()=>{
    const h=await fixture(),s=await h.start(),controller=new AbortController();controller.abort();
    const out=await h.integration.dispatch({},{...s.scope,call_id:'cancel'},s.ticket,{...s.runtime,signal:controller.signal});
    expect(out.code).toBe('PRICING_TIMEOUT');expect(h.shared.rows).toHaveLength(0);
  });
  test('oversized complete capture is unavailable, counted and never relabelled insufficient samples',async()=>{
    const {row}=require('./slice-b-helpers');
    const h=await fixture({rows:Array.from({length:256},(_,i)=>row(i))}),s=await h.start();
    const out=await h.integration.dispatch({},{...s.scope,call_id:'oversized'},s.ticket,s.runtime);
    expect(out.code).toBe('PRICING_RESOURCE_LIMIT');expect(out.statistics).toBeNull();expect(out.insight_ref).toBeNull();
    expect(h.shared.rows[0]).toMatchObject({status:'failed',result:{outcome:'error',original_capture:null}});
    await h.integration.dispatch({},{...s.scope,call_id:'oversized_retry'},s.ticket,s.runtime);
    expect(h.log.filter(x=>x.text===PUBLIC_LISTING_SQL)).toHaveLength(1);expect(h.shared.toolCalls).toBe(1);
  });
  test('Pricing aggregates are excluded from legacy facts, candidates and result ledgers',async()=>{
    const h=await fixture(),s=await h.start();await h.integration.dispatch({},{...s.scope,call_id:'aggregate'},s.ticket,s.runtime);
    const ledger=await h.transaction(c=>loadEvidenceLedger(s.scope,h.events,c));
    expect(ledger.facts.size).toBe(0);expect(ledger.candidates.size).toBe(0);expect(ledger.results).toHaveLength(0);
    expect(()=>validateToolResult(h.shared.rows[0].result.envelope)).toThrow();
  });
  test('synthetic positive stays explicitly synthetic; producer does not change Task State',async()=>{
    const h=await fixture({production:false});h.successfulModel();const state=clone(h.owned.state),out=await h.submit();
    expect(out.response.pricing.outcome).toBe('ok');expect(out.response.pricing.statistics).not.toBeNull();
    expect(out.response.message).toMatch(/^Synthetic demonstration only/);expect(h.db.conversation.task_state).toEqual(state);
    expect(JSON.stringify(h.model.createResponse.mock.calls)).not.toMatch(/original_capture|capture_digest|provider_user_id|source_leaf_digest/);
  });
});

describe('existing final transaction remains the only assistant writer',()=>{
  test('actual runtime factory composes the controlled seam without changing global six-tool Registry',async()=>{
    const h=await fixture();h.successfulModel();
    const old=process.env.AI_V3_ENABLED;process.env.AI_V3_ENABLED='false';
    let createAiV3Runtime;
    try{({createAiV3Runtime}=require('../../src/ai-v3'));}finally{
      if(old===undefined)delete process.env.AI_V3_ENABLED;else process.env.AI_V3_ENABLED=old;
    }
    const runtime=createAiV3Runtime(h.config,{transaction:h.transaction,responsesClient:h.model,pricingIntegration:h.integration,logger:()=>{}});
    expect(runtime.pricingIntegration).toBe(h.integration);expect(Object.keys(registry)).toHaveLength(6);
    const service=createConversationService({config:h.config,runtime,transaction:h.transaction,
      conversations:h.conversations,messages:h.messages,events:h.events,authorize:async()=>{}});
    await service.initialize();const result=await service.submit(h.scope.user_id,h.scope.conversation_id,h.body);
    expect(result.response.status).toBe('pricing_analysis');expect(h.db.assistants).toHaveLength(1);
  });
  test.each(['price','membership','version'])('fresh changed source %s rolls back final assistant persistence',async kind=>{
    const h=await fixture();h.successfulModel();let queries=0;
    h.hooks.query=({text})=>{
      if(text!==PUBLIC_LISTING_SQL||++queries!==2)return;
      if(kind==='price')h.shared.sourceRows[0].price_minor='101';
      if(kind==='membership')h.shared.sourceRows.pop();
      if(kind==='version')h.shared.sourceRows[0].service_revision='2026-10-19T12:00:00.000001Z';
    };
    await expect(h.submit()).rejects.toMatchObject({code:'AI_V3_UNAVAILABLE'});
    expect(queries).toBe(2);expect(h.db.assistants).toHaveLength(0);
    expect(h.conversations.commitState).not.toHaveBeenCalled();
    expect(h.shared.rows[0].status).toBe('completed');expect(h.shared.toolCalls).toBe(1);
    expect(h.log.some(x=>x.kind==='rollback')).toBe(true);
  });
  test('source changes with an identical synthetic median still reject',async()=>{
    const h=await fixture({production:false});h.successfulModel();let requests=0;
    h.hooks.model=()=>{if(++requests===2)h.shared.sourceRows[0].price_minor='101';};
    await expect(h.submit()).rejects.toMatchObject({code:'AI_V3_UNAVAILABLE'});
    const original=h.shared.rows[0].result.envelope.data.result;
    const {createPricingService}=require('../../src/pricing/pricing.service');
    const fresh=await createPricingService({environment:'synthetic_test',clock:h.clock,
      contextProvider:{resolve:async()=>h.h.input.context},policyRegistry:{lookup:async()=>h.h.input.policy},
      repository:h.syntheticRepository,syntheticMetadataProvider:h.h.syntheticMetadataProvider})
      .analyze({binding_ref:h.h.input.context.context_hash},h.client(),{deadline_at:'2026-10-20T01:00:00.000Z'});
    expect(fresh.kind).toBe('analysis');expect(fresh.result.statistics.median).toEqual(original.statistics.median);
    expect(h.db.assistants).toHaveLength(0);
  });
  test.each(['policy','revision','needs','location','capability'])('stale %s rejects current Pricing selection/finalization',async kind=>{
    const h=await fixture();h.successfulModel();let models=0;
    h.hooks.model=()=>{
      if(++models!==2)return;
      if(kind==='policy')h.h.input.policy={state:'missing'};
      if(kind==='revision')h.db.turn.task_snapshot.metadata.revision++;
      if(kind==='needs')h.db.turn.task_snapshot.needs[0].description='unsupported changed need';
      if(kind==='location')h.db.turn.task_snapshot.metadata.location_authority.status='pending';
      if(kind==='capability')h.settings.enabled=false;
    };
    await expect(h.submit()).rejects.toMatchObject({code:'AI_V3_UNAVAILABLE'});
    expect(h.db.assistants).toHaveLength(0);expect(h.shared.toolCalls).toBe(1);
  });
  test.each(['original_expiry','after_fresh_expiry'])('%s cannot be persisted as current Pricing',async kind=>{
    const h=await fixture();h.successfulModel();let models=0,reads=0;
    h.hooks.model=()=>{
      if(++models===2&&kind==='original_expiry')h.setClock(h.shared.rows[0].result.envelope.expires_at);
    };
    h.hooks.query=({text})=>{
      if(text===PUBLIC_LISTING_SQL&&++reads===2&&kind==='after_fresh_expiry')h.setClock(h.shared.rows[0].result.envelope.expires_at);
    };
    await expect(h.submit()).rejects.toMatchObject({code:'AI_V3_UNAVAILABLE'});
    expect(h.db.assistants).toHaveLength(0);
  });
  test.each(['state_commit','turn_finish'])('%s failure rolls back an already inserted assistant',async kind=>{
    const h=await fixture();h.successfulModel();
    h.settings.failState=kind==='state_commit';h.settings.failFinish=kind==='turn_finish';
    await expect(h.submit()).rejects.toBeDefined();
    expect(h.messages.insertAssistant).toHaveBeenCalledTimes(1);expect(h.db.assistants).toHaveLength(0);
    expect(h.db.conversation.state_revision).toBe(1);expect(h.db.turn.processing_status).toBe('failed');
    expect(h.shared.rows[0].status).toBe('completed');
  });
  test('deadline expiring immediately after final preparation prevents insertion',async()=>{
    const h=await fixture(),s=await h.start();
    const observed=await h.integration.dispatch({},{...s.scope,call_id:'prepare'},s.ticket,s.runtime);
    const decision={schema_version:'ai-v3-pricing-decision-v1a',status:'pricing_analysis',insight_ref:observed.insight_ref};
    await h.transaction(async c=>{
      const dto=await h.integration.prepare(decision,s.ticket,s.scope,c,s.runtime);
      h.setClock(s.runtime.deadline_at);
      await expect(h.integration.beforeSave(dto,s.ticket,s.scope,c,s.runtime)).rejects.toMatchObject({code:'PRICING_TIMEOUT'});
    });
    expect(h.messages.insertAssistant).not.toHaveBeenCalled();
  });
  test('only the original same-client prepared DTO is eligible for final save',async()=>{
    const h=await fixture(),s=await h.start();
    const observation=await h.integration.dispatch({},{...s.scope,call_id:'brand'},s.ticket,s.runtime);
    await h.transaction(async c=>{
      const dto=await h.integration.prepare({schema_version:'ai-v3-pricing-decision-v1a',status:'pricing_analysis',insight_ref:observation.insight_ref},s.ticket,s.scope,c,s.runtime);
      expect(Object.isFrozen(dto)).toBe(true);
      await expect(h.integration.beforeSave(clone(dto),s.ticket,s.scope,c,s.runtime)).rejects.toMatchObject({code:'PRICING_FINALIZATION_REQUIRED'});
      await expect(h.integration.beforeSave(dto,s.ticket,s.scope,h.client(),s.runtime)).rejects.toMatchObject({code:'PRICING_FINALIZATION_REQUIRED'});
    });
  });
  test('model-authored monetary narrative is rejected instead of persisted',async()=>{
    const h=await fixture();h.successfulModel();let round=0;
    h.model.createResponse.mockImplementation(async request=>{
      if(++round===1)return call();
      const observed=JSON.parse(request.input.find(x=>x.type==='function_call_output').output);
      return response({schema_version:'ai-v3-pricing-decision-v1a',status:'pricing_analysis',insight_ref:observed.insight_ref,message:'Fair price is TRY 100',amount_minor:'100'});
    });
    await expect(h.submit()).rejects.toBeDefined();expect(h.db.assistants).toHaveLength(0);
  });
  test('missing policy stays an assessment-only negative without manufacturing source approval',async()=>{
    const h=await fixture({policyState:{state:'missing'}});h.successfulModel();const out=await h.submit();
    expect(out.response.pricing.outcome).toBe('insufficient_data');
    expect(out.response.pricing.reasons).toContain('POLICY_NOT_APPROVED');
    expect(out.response.pricing.statistics).toBeNull();
    expect(h.log.filter(x=>x.text===PUBLIC_LISTING_SQL)).toHaveLength(0);
    expect(h.shared.rows[0].result.original_capture.acquisition).toBeNull();
  });
});

test('cancellation after committed admission preserves marker and allows no acquisition',async()=>{
  const h=await fixture(),s=await h.start(),controller=new AbortController();
  h.hooks.afterCommit=()=>{
    if(h.shared.rows.some(r=>r.status==='processing'))controller.abort();
  };
  const out=await h.integration.dispatch({},{...s.scope,call_id:'late_cancel'},s.ticket,{...s.runtime,signal:controller.signal});
  expect(out.code).toBe('PRICING_TIMEOUT');expect(h.shared.rows).toHaveLength(1);expect(h.shared.toolCalls).toBe(1);
  expect(h.log.filter(x=>x.text===PUBLIC_LISTING_SQL)).toHaveLength(0);
  delete h.hooks.afterCommit;
  expect((await h.integration.dispatch({},{...s.scope,call_id:'late_cancel_again'},s.ticket,s.runtime)).code).toBe('PRICING_ALREADY_EVALUATED');
});
test('provider failures are sanitized before any model call or private diagnostic',async()=>{
  const h=await fixture();h.admissionProvider.resolve.mockRejectedValue(Error('PRIVATE_POLICY_PASSWORD'));
  await expect(h.submit()).rejects.toMatchObject({code:'PRICING_CAPABILITY_REQUIRED',message:'Pricing request cannot be completed safely.'});
  expect(h.model.createResponse).not.toHaveBeenCalled();
});

test('default runtime factory ignores forged integration and advertises six original tools',async()=>{
  const h=await fixture(),s=await h.start();h.model.createResponse.mockResolvedValue(response({status:'unavailable',clarification:null},false));
  const {createAiV3Runtime}=require('../../src/ai-v3');
  const runtime=createAiV3Runtime(h.config,{transaction:h.transaction,responsesClient:h.model,logger:()=>{},
    pricingIntegration:{enabled:true,mode:'offline_mock',capability:'pricing-analysis-v1a'}});
  expect(runtime.pricingIntegration).toBeUndefined();
  await runtime.runTurn({scope:s.scope,deadline:new Date(s.runtime.deadline_at),signal:s.runtime.signal,pricingRequest:s.ticket});
  expect(h.model.createResponse.mock.calls[0][0].tools).toEqual(nativeTools());
  expect(h.model.createResponse.mock.calls[0][0].instructions).toBe(systemInstructions);
});





