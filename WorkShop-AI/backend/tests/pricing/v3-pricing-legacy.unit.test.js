'use strict';

const fs=require('node:fs');
const path=require('node:path');
const {fixture}=require('./v3-pricing-fixture');
const {clone,uuid}=require('./helpers');
const {registry}=require('../../src/ai-v3/tools/registry');
const {nativeTools}=require('../../src/ai-v3/llm/context-builder');
const {systemInstructions,AI_V3_PROMPT_VERSION}=require('../../src/ai-v3/llm/system-instructions');
const {modelToolArgumentSchemas,toolArgumentSchemas}=require('../../src/ai-v3/schemas/tool-arguments.schemas');
const {validateToolResult}=require('../../src/ai-v3/schemas/tool-results.schemas');
const {publicResponseSchema}=require('../../src/ai-v3/schemas/public-response.schema');
const {recommendationDecisionSchema}=require('../../src/ai-v3/schemas/recommendation-decision.schema');
const {createToolDispatcher}=require('../../src/ai-v3/tools/dispatcher');
const {createToolEventRepository}=require('../../src/ai-v3/repositories/tool-event.repository');
const {loadEvidenceLedger}=require('../../src/ai-v3/orchestration/evidence-ledger');
const {createReasoningLoop}=require('../../src/ai-v3/orchestration/reasoning-loop');
const {getAiV3RuntimeConfig}=require('../../src/ai-v3/config/env');
const {requestHash}=require('../../src/ai-v3/orchestration/conversation-state');
const {AI_CATEGORY_PAGE_LIMIT}=require('../../src/ai-v3/tools/get-ai-service-catalogue');
const {TOOL_NAME}=require('../../src/ai-v3/tools/pricing-stage.contract');

const names=['get_service_categories','resolve_location','update_task_state','search_providers',
  'get_provider_details','check_provider_availability'];
function oldEvent(f){
  const result={tool_event_id:uuid(9001),tool_name:'get_service_categories',tool_version:'ai-v3-tools-v1',status:'empty',
    task_revision:1,observed_at:'2026-10-20T00:00:00.000Z',expires_at:'2026-10-21T00:00:00.000Z',
    data:{categories:[],has_more:false,next_cursor:null},evidence:[],error:null};
  return {id:result.tool_event_id,conversation_id:f.owner.conversation_id,turn_id:f.owner.turn_id,call_id:f.scope.call_id,
    tool_name:result.tool_name,tool_version:result.tool_version,status:'completed',task_revision:1,
    arguments:{cursor:null,limit:AI_CATEGORY_PAGE_LIMIT},result};
}
describe('Slice C: original six tools and closed legacy validation',()=>{
  test('live registry, argument maps, native schemas and prompt remain exactly six',async()=>{
    const before=clone(nativeTools()),f=fixture();await f.run();
    expect(Object.keys(registry)).toEqual(names);expect(Object.keys(modelToolArgumentSchemas)).toEqual(names);
    expect(Object.keys(toolArgumentSchemas)).toEqual(names);expect(nativeTools()).toEqual(before);
    expect(nativeTools().map(t=>t.name)).toEqual(names);expect(Object.values(registry).every(e=>e.version==='ai-v3-tools-v1')).toBe(true);
    expect(systemInstructions).toContain('Tools are exactly the six supplied native functions.');
    expect(systemInstructions).not.toContain(TOOL_NAME);expect(AI_V3_PROMPT_VERSION).toBe('ai-v3-phase4-prompt-v6-objective-v1');
  });
  test('original dispatcher denies a hidden pricing invocation before transactions',async()=>{
    const f=fixture(),transaction=jest.fn(work=>work(f.client));
    const dispatcher=createToolDispatcher({transaction,locationService:f.locationService});
    await expect(dispatcher.dispatchModel(TOOL_NAME,{},f.scope)).rejects.toMatchObject({code:'UNKNOWN_TOOL'});
    await expect(dispatcher.dispatch(TOOL_NAME,{},f.scope)).rejects.toMatchObject({code:'UNKNOWN_TOOL'});
    expect(transaction).not.toHaveBeenCalled();expect(f.pricingService.analyze).not.toHaveBeenCalled();
  });
  test('legacy model loop supplies six tools and rejects a hidden pricing call',async()=>{
    const f=fixture(),dispatcher={dispatch:jest.fn()},client={createResponse:jest.fn()
      .mockResolvedValueOnce({status:'completed',output:[{type:'function_call',name:TOOL_NAME,arguments:'{}',call_id:'hidden_pricing'}]})
      .mockResolvedValueOnce({status:'completed',output:[{type:'message',role:'assistant',status:'completed',content:[
        {type:'output_text',text:JSON.stringify({status:'out_of_scope',clarification:null})}]}]})};
    const config=getAiV3RuntimeConfig({AI_V3_ENABLED:'true',AI_V3_MODEL:'gpt-6-luna',
      AI_V3_REFERENCE_SECRET:'ab'.repeat(32),AI_V3_API_KEY:'offline-not-sent'});
    const run=createReasoningLoop({config,client,dispatcher,getContext:async()=>({state:clone(f.state),turn:clone(f.turn),modelContext:{}})});
    const out=await run({scope:f.owner,deadline:new Date(Date.now()+5000),signal:new AbortController().signal});
    expect(out.decision.status).toBe('out_of_scope');expect(dispatcher.dispatch).not.toHaveBeenCalled();
    expect(f.pricingService.analyze).not.toHaveBeenCalled();
    for(const [request] of client.createResponse.mock.calls){
      expect(request.tools.map(t=>t.name)).toEqual(names);expect(request.instructions).toBe(systemInstructions);
    }
    const rejected=client.createResponse.mock.calls[1][0].input.find(i=>i.type==='function_call_output');
    expect(JSON.parse(rejected.output)).toMatchObject({status:'error',error_code:'UNKNOWN_TOOL'});
  });
  test('old completed events validate and load without granting pricing authority',async()=>{
    const f=fixture(),event=oldEvent(f);f.events.push(event);expect(validateToolResult(event.result)).toEqual(event.result);
    const ledger=await loadEvidenceLedger(f.scope,createToolEventRepository(),f.client,Date.parse('2026-10-20T00:00:00.000Z'));
    expect(ledger.results).toHaveLength(1);expect(ledger.candidates.size).toBe(0);expect(ledger.facts.size).toBe(0);
    expect(Object.keys(ledger)).not.toContain('pricingInsights');
  });
  test('existing dispatcher call-ID replay and conflict checks remain exercised',async()=>{
    const f=fixture(),event=oldEvent(f);f.events=[event];const query=f.client.query.getMockImplementation();
    f.client.query.mockImplementation(async(sql,values)=>{
      if(sql.startsWith('SET LOCAL'))return {rows:[]};return query(sql,values);
    });
    const dispatcher=createToolDispatcher({transaction:work=>work(f.client),locationService:f.locationService});
    expect(await dispatcher.dispatchModel('get_service_categories',{},f.scope)).toEqual(event.result);
    expect(await dispatcher.dispatchModel('get_service_categories',{},f.scope)).toEqual(event.result);
    expect(f.queries.every(q=>!/^\s*(INSERT|UPDATE|DELETE)\b/i.test(q.sql))).toBe(true);
    event.arguments={cursor:null,limit:49};
    await expect(dispatcher.dispatchModel('get_service_categories',{},f.scope)).rejects.toMatchObject({code:'TOOL_CALL_CONFLICT'});
  });
  test('staging classification cannot pass legacy evidence, decision or public-result validators',async()=>{
    const f=fixture(),stage=await f.run();expect(()=>validateToolResult(stage)).toThrow();
    const envelope={...oldEvent(f).result,tool_name:TOOL_NAME,tool_version:'ai-pricing-v1a-tools-v1',status:'ok',data:stage};
    expect(()=>validateToolResult(envelope)).toThrow();
    expect(recommendationDecisionSchema.safeParse({status:'pricing_analysis',insight_ref:uuid(1)}).success).toBe(false);
    expect(publicResponseSchema.safeParse({status:'pricing_analysis',pricing:stage}).success).toBe(false);
  });
  test('legacy request hashes are untouched by offline capability advertisement',async()=>{
    const body={message:'repair',context:null},before=requestHash(body),f=fixture();
    await f.stage.nativeTools(f.scope,f.client,f.runtime);expect(requestHash(body)).toBe(before);
    expect(body).toEqual({message:'repair',context:null});
  });
  test('new code has no model, quote, payment, write or money-algorithm dependency',()=>{
    const root=path.resolve(__dirname,'../../src/ai-v3/tools');
    for(const file of ['get-market-price-insights.js','pricing-staging-dispatcher.js','pricing-stage.contract.js']){
      const source=fs.readFileSync(path.join(root,file),'utf8');
      expect(source).not.toMatch(/require\(['"][^'"]*(?:openai|responses-client|stripe|workflow|database|registry|conversation\.service|evidence-ledger)/);
      expect(source).not.toMatch(/\b(?:fetch|listen|connect|createResponse|median|quantile|roundHalfEven|fact|saveWorking|finishValidated)\s*\(/);
      expect(source).not.toMatch(/\b(?:INSERT|UPDATE|DELETE|CREATE|ALTER|DROP)\s+(?:INTO|TABLE|FROM|ai_|services|quotes|bookings|payments)/i);
      expect(source).not.toMatch(/Number\s*\([^)]*(?:amount|minor)|parseFloat|toFixed/);
    }
    // D3-B2 permits an explicitly injected test-only seam. Default runtime
    // construction must still supply no capability or automatic Pricing provider.
    const entrypoint=fs.readFileSync(path.resolve(root,'../index.js'),'utf8');
    expect(entrypoint).toContain('const runtime = createAiV3Runtime(config);');
    expect(entrypoint).not.toMatch(/createPricingIntegration\s*\(/);
  });
});
