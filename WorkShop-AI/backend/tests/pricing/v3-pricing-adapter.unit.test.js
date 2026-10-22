'use strict';

const {fixture,now}=require('./v3-pricing-fixture');
const {clone,seal,uuid}=require('./helpers');
const {digest}=require('../../src/pricing/primitives');
const {PricingSourceError}=require('../../src/pricing/source-contract');
const {TOOL_NAME,TOOL_VERSION,modelArguments,pricingNativeTool,observationSchema,bindingRef}=require('../../src/ai-v3/tools/pricing-stage.contract');

describe('Slice C: exact native identity, offline rollout and model choice',()=>{
  test('seventh offline definition is exact strict empty-object JSON Schema',async()=>{
    const f=fixture(),tools=await f.stage.nativeTools(f.scope,f.client,f.runtime);
    expect(tools).toHaveLength(7);expect(tools.slice(0,6)).toEqual(f.options.legacyTools());
    expect(tools[6]).toEqual(pricingNativeTool());expect(tools[6].name).toBe(TOOL_NAME);
    expect(TOOL_VERSION).toBe('ai-pricing-v1a-tools-v1');expect(tools[6].strict).toBe(true);
    expect(tools[6].parameters).toEqual({type:'object',properties:{},required:[],additionalProperties:false});
    expect(modelArguments.parse({})).toEqual({});
  });
  test.each(['user_id','customer_id','conversation_id','turn_id','task_revision','location_ref','location_token',
    'category_ids','quote_id','price_minor','unit','scope','source_rows','policy','min_sample_count','statistics',
    'evidence_id','context_hash','synthetic','environment'])(
    'model cannot supply %s',async field=>{
      const f=fixture(),out=await f.run({[field]:'forged'});expect(out.error_code).toBe('INVALID_TOOL_ARGUMENTS');
      expect(f.pricingService.analyze).not.toHaveBeenCalled();expect(f.client.query).not.toHaveBeenCalled();
    });
  test.each([null,[],true,'{}',42])('non-object arguments %s are rejected',async args=>{
    const f=fixture();expect((await f.run(args)).error_code).toBe('INVALID_TOOL_ARGUMENTS');
  });
  test.each([
    {mode:undefined,offlineRolloutEnabled:undefined},
    {mode:'production',offlineRolloutEnabled:true},
    {mode:'offline_mock',offlineRolloutEnabled:false},
  ])('default/production/disabled composition remains six tools (%#)',async overrides=>{
    const f=fixture(),stage=f.make(overrides);expect(await stage.nativeTools(f.scope,f.client,f.runtime)).toEqual(f.options.legacyTools());
    const out=await stage.dispatchModel(TOOL_NAME,{},f.scope,f.client,f.runtime);expect(out.error_code).toBe('PRICING_DISABLED');
    expect(f.admissionProvider.resolve).not.toHaveBeenCalled();expect(f.pricingService.analyze).not.toHaveBeenCalled();
  });
  test('advertised capability alone does not supply accepted capability',async()=>{
    const f=fixture();f.admission.accepted_capability=null;
    expect((await f.stage.nativeTools(f.scope,f.client,f.runtime)).map(t=>t.name)).not.toContain(TOOL_NAME);
    expect((await f.run()).error_code).toBe('CLIENT_CAPABILITY_REQUIRED');expect(f.pricingService.analyze).not.toHaveBeenCalled();
  });
  test.each(['environment','offline_rollout_enabled'])('server admission requires %s',async field=>{
    const f=fixture();f.admission[field]=field==='environment'?'production':false;
    expect((await f.run()).error_code).toBe('PRICING_DISABLED');expect(f.pricingService.analyze).not.toHaveBeenCalled();
  });
  test('mock Responses selects tool autonomously; adapter issues no model request',async()=>{
    const f=fixture(),provider={createResponse:jest.fn(async()=>({status:'completed',output:[
      {type:'function_call',name:TOOL_NAME,arguments:'{}',call_id:'chosen_by_mock_model'}]}))};
    const tools=await f.stage.nativeTools(f.scope,f.client,f.runtime);
    const response=await provider.createResponse({tools,input:[{role:'user',content:'Explain available pricing information.'}]});
    const call=response.output[0],out=await f.stage.dispatchModel(call.name,JSON.parse(call.arguments),
      {...f.scope,call_id:call.call_id},f.client,f.runtime);
    expect(out.status).toBe('analysis');expect(out.authoritative).toBe(false);expect(out.public_response_available).toBe(false);
    expect(provider.createResponse).toHaveBeenCalledTimes(1);expect(f.pricingService.analyze).toHaveBeenCalledTimes(1);
  });
  test('a mock model choosing no tool causes no pricing execution',async()=>{
    const f=fixture(),provider={createResponse:jest.fn(async()=>({status:'completed',output:[{type:'message',content:[]}]}))};
    await provider.createResponse({tools:await f.stage.nativeTools(f.scope,f.client,f.runtime)});
    expect(f.pricingService.analyze).not.toHaveBeenCalled();
  });
});

describe('Slice C: current owned context and unchanged state',()=>{
  test('server binds context hash, owner/revision, location epoch and supplied transaction/deadline',async()=>{
    const f=fixture(),before=clone(f.state),out=await f.run();expect(out.analysis_status).toBe('ok');
    const [binding,client,runtime]=f.pricingService.analyze.mock.calls[0];
    expect(binding).toEqual({binding_ref:bindingRef({scope:f.scope,state:f.state,context:f.input.context})});
    expect(client).toBe(f.client);expect(runtime.deadline_at).toBe(f.runtime.deadline_at);expect(runtime.signal).toBe(f.runtime.signal);
    expect(f.state).toEqual(before);expect(f.turn.execution_metadata.tool_calls).toBe(0);
    expect(f.queries.every(q=>/^\s*SELECT\b/i.test(q.sql))).toBe(true);
    expect(f.queries.some(q=>q.sql.includes('FOR UPDATE OF c,m'))).toBe(true);
    expect(f.queries.some(q=>q.sql.includes('quotes')||q.sql.includes('bookings')||q.sql.includes('payments'))).toBe(false);
  });
  test.each(['user_id','conversation_id','turn_id'])('foreign %s is rejected before source access',async field=>{
    const f=fixture();expect((await f.run({}, {...f.scope,[field]:uuid(9999)})).error_code).toBe('TURN_NOT_ACTIVE');
    expect(f.client.query).not.toHaveBeenCalled();expect(f.pricingService.analyze).not.toHaveBeenCalled();
  });
  test.each([
    ['inactive turn',f=>{f.active=false;},'TURN_NOT_ACTIVE'],
    ['completed turn',f=>{f.turn.processing_status='completed';},'TURN_NOT_ACTIVE'],
    ['inactive account',f=>{f.accountStatus='suspended';},'ACCOUNT_INACTIVE'],
    ['wrong role',f=>{f.roles=['provider'];},'FORBIDDEN'],
    ['stale task revision',f=>{f.state.metadata.revision=2;},'STALE_TASK_REVISION'],
    ['missing category',f=>{f.state.category_ids=[];},'TASK_INFORMATION_REQUIRED'],
    ['unknown category',f=>{f.state.metadata.field_status.category_ids='unknown';},'TASK_INFORMATION_REQUIRED'],
    ['inactive category',f=>{f.catalog.activeCategories.mockResolvedValue([]);},'TASK_INFORMATION_REQUIRED'],
    ['missing owned source',f=>{f.sourceOwned=false;},'TASK_INFORMATION_REQUIRED'],
    ['unconfirmed verified-only',f=>{f.state.verified_only=true;},'TASK_INFORMATION_REQUIRED'],
    ['missing needs source',f=>{f.state.source_refs=f.state.source_refs.filter(r=>r.field!=='needs');},'TASK_INFORMATION_REQUIRED'],
  ])('%s prevents pricing execution',async(_name,mutate,code)=>{
    const f=fixture();mutate(f);expect((await f.run()).error_code).toBe(code);expect(f.pricingService.analyze).not.toHaveBeenCalled();
  });
  test('pending Location Authority cannot retrieve or be restored by a hash',async()=>{
    const f=fixture();f.state.metadata.location_authority.status='pending';f.state.metadata.location_authority.active_ref=null;
    f.state.metadata.field_status.location_ref='unknown';expect((await f.run()).error_code).toBe('TASK_INFORMATION_REQUIRED');
    expect(f.pricingService.analyze).not.toHaveBeenCalled();
  });
  test.each([
    c=>{c.geography.point.latitude='42';},c=>{c.geography.authority_revision=2;},
    c=>{c.geography.summary.city='Different city';},c=>{c.verified_only=true;},c=>{c.categories[0].id=uuid(99);},
  ])('trusted resolver inconsistencies fail context binding (%#)',async mutate=>{
    const f=fixture();mutate(f.input.context);seal(f.input);expect((await f.run()).error_code).toBe('TASK_CONTEXT_MISMATCH');
    expect(f.pricingService.analyze).not.toHaveBeenCalled();
  });
  test('unregistered context binding or foreign admission cannot be supplied by a client',async()=>{
    const f=fixture();f.contextBinding.resolveAndBind.mockResolvedValue({context:f.input.context,binding_ref:digest('forged')});
    expect((await f.run()).error_code).toBe('TASK_CONTEXT_MISMATCH');
    const g=fixture();g.admission.user_id=uuid(99);expect((await g.run()).error_code).toBe('TURN_NOT_ACTIVE');
  });
});

describe('Slice C: service classification, no aggregate authority, deadlines and replay bounds',()=>{
  test('valid insufficiency is an assessment and no receipt/source data reaches the observation',async()=>{
    const f=fixture();f.serviceHarness.policyRegistry.lookup.mockResolvedValue({state:'missing'});
    const out=await f.run();expect(out).toMatchObject({status:'analysis',analysis_status:'insufficient_data',
      reasons:['POLICY_NOT_APPROVED'],error_code:null,statistics:null,authoritative:false,public_response_available:false});
    expect(f.serviceHarness.repository.readCohort).not.toHaveBeenCalled();
    expect(JSON.stringify(out)).not.toMatch(/private_manifest|receipt|binding_ref|context_hash|source_record|location_ref|latitude|provider_id|insight_ref|evidence/);
  });
  test('missing trusted comparison still produces analytical insufficiency through the service',async()=>{
    const f=fixture();f.input.context.comparison=null;seal(f.input);
    const out=await f.run();expect(out.status).toBe('analysis');expect(out.analysis_status).toBe('insufficient_data');
    expect(out.reasons).toContain('COMPARISON_CONTEXT_UNVERIFIED');expect(f.serviceHarness.repository.readCohort).not.toHaveBeenCalled();
  });
  test('synthetic positive statistics are withheld pending Slice D',async()=>{
    const out=await fixture().run();expect(out.analysis_status).toBe('ok');expect(out.statistics).toBeNull();
    expect(out.source_population).toBe('synthetic_fixture');expect(out.execution_scope).toBe('offline_staging_only');
    expect(observationSchema.safeParse({...out,insight_ref:uuid(1)}).success).toBe(false);
    expect(observationSchema.safeParse({...out,statistics:{median_minor:'200'}}).success).toBe(false);
  });
  test('infrastructure failure is unavailable, sanitized and never no-match',async()=>{
    const f=fixture();f.pricingService.analyze.mockRejectedValue(new Error('SECRET SQL credentials'));
    const out=await f.run();expect(out).toMatchObject({status:'unavailable',analysis_status:null,error_code:'PRICING_SOURCE_UNAVAILABLE',reasons:[]});
    expect(JSON.stringify(out)).not.toMatch(/SECRET|SQL|credentials|NO_COMPARABLE_SAMPLES|no_match/);
  });
  test.each([null,{},[],{kind:'analysis',result:{status:'ok'},private_manifest:{}}])('malformed service outcome fails invalid (%#)',async value=>{
    const f=fixture();f.pricingService.analyze.mockResolvedValue(value);expect((await f.run()).error_code).toBe('PRICING_SOURCE_INVALID');
  });
  test('explicit service unavailable retains its sanitized code',async()=>{
    const f=fixture();f.serviceHarness.repository.readCohort.mockRejectedValue(Object.assign(new Error('private'),{code:'57014'}));
    const out=await f.run();expect(out.status).toBe('unavailable');expect(out.error_code).toBe('PRICING_SOURCE_UNAVAILABLE');
  });
  test.each(['PRICING_TIMEOUT','PRICING_RESOURCE_LIMIT','PRICING_SOURCE_INVALID'])(
    'typed service failure preserves %s without turning it into an assessment',async code=>{
      const f=fixture();f.serviceHarness.repository.readCohort.mockRejectedValue(new PricingSourceError(code));
      expect(await f.run()).toMatchObject({status:'unavailable',analysis_status:null,error_code:code,reasons:[]});
    });
  test('a valid-shaped service assessment for another context is rejected',async()=>{
    const f=fixture(),analyze=f.pricingService.analyze.getMockImplementation();
    f.pricingService.analyze.mockImplementation(async(...args)=>{
      const out=await analyze(...args);out.result.context.geography.city='Unrelated location';return out;
    });
    expect((await f.run()).error_code).toBe('PRICING_SOURCE_INVALID');
  });
  test('same call ID replays without new service acquisition; new ID cannot retry unchanged context',async()=>{
    const f=fixture(),first=await f.run(),second=await f.run();expect(second).toEqual(first);
    expect(f.pricingService.analyze).toHaveBeenCalledTimes(1);
    expect((await f.run({}, {...f.scope,call_id:'another_call'})).error_code).toBe('PRICING_ALREADY_EVALUATED');
    expect(f.pricingService.analyze).toHaveBeenCalledTimes(1);
  });
  test('failed service call is replayable but cannot be reacquired under a new ID',async()=>{
    const f=fixture();f.pricingService.analyze.mockRejectedValue(new Error('private'));
    const first=await f.run();expect(await f.run()).toEqual(first);
    expect((await f.run({}, {...f.scope,call_id:'retry'})).error_code).toBe('PRICING_ALREADY_EVALUATED');
    expect(f.pricingService.analyze).toHaveBeenCalledTimes(1);
  });
  test('same call ID conflicts after a real revision/context change',async()=>{
    const f=fixture();await f.run();f.state.metadata.revision=2;
    expect((await f.run({}, {...f.scope,task_revision:2})).error_code).toBe('TOOL_CALL_CONFLICT');
  });
  test('replay rechecks active ownership and Location Authority',async()=>{
    const f=fixture();await f.run();f.active=false;expect((await f.run()).error_code).toBe('TURN_NOT_ACTIVE');
    expect(f.pricingService.analyze).toHaveBeenCalledTimes(1);
  });
  test('existing V3 call budget and offline attempts are capped at 20',async()=>{
    const f=fixture();f.turn.execution_metadata.tool_calls=20;expect((await f.run()).error_code).toBe('TOOL_CALL_LIMIT');
    expect(f.pricingService.analyze).not.toHaveBeenCalled();
    const g=fixture();await g.run();for(let i=1;i<20;i++)expect((await g.run({}, {...g.scope,call_id:'repeat_'+i})).error_code).toBe('PRICING_ALREADY_EVALUATED');
    expect((await g.run({}, {...g.scope,call_id:'over_limit'})).error_code).toBe('TOOL_CALL_LIMIT');
  });
  test('genuine new revision can attempt a new assessment within the shared bound',async()=>{
    const f=fixture();await f.run();f.state.metadata.revision=2;
    expect((await f.run({}, {...f.scope,task_revision:2,call_id:'new_revision'})).status).toBe('analysis');
    expect(f.pricingService.analyze).toHaveBeenCalledTimes(2);
  });
  test('deadline and cancellation prevent or interrupt work without a late result',async()=>{
    const f=fixture();f.runtime.deadline_at=now;expect((await f.run()).error_code).toBe('PRICING_TIMEOUT');
    expect(f.pricingService.analyze).not.toHaveBeenCalled();
    const g=fixture(),controller=new AbortController();g.runtime.signal=controller.signal;
    g.pricingService.analyze.mockImplementation(()=>new Promise(()=>{}));const pending=g.run();
    await new Promise(resolve=>setImmediate(resolve));controller.abort();expect((await pending).error_code).toBe('PRICING_TIMEOUT');
  });
  test('earlier server turn deadline is propagated to the service',async()=>{
    const f=fixture();f.turn.execution_metadata.deadline_at='2026-10-20T00:00:02.000Z';
    await f.run();expect(f.pricingService.analyze.mock.calls[0][2].deadline_at).toBe(f.turn.execution_metadata.deadline_at);
  });
  test('hung dependency terminates at the finite call ceiling',async()=>{
    jest.useFakeTimers();try{const f=fixture();f.pricingService.analyze.mockImplementation(()=>new Promise(()=>{}));
      const pending=f.run();await jest.advanceTimersByTimeAsync(5000);expect((await pending).error_code).toBe('PRICING_TIMEOUT');
    }finally{jest.useRealTimers();}
  });
  test('concurrent dispatch cannot double-acquire a pricing cohort',async()=>{
    const f=fixture();let release;f.pricingService.analyze.mockImplementation(()=>new Promise(resolve=>{release=resolve;}));
    const pending=f.run();await new Promise(resolve=>setImmediate(resolve));
    expect((await f.run()).error_code).toBe('TOOL_CALL_IN_PROGRESS');
    release(null);expect((await pending).error_code).toBe('PRICING_SOURCE_INVALID');expect(f.pricingService.analyze).toHaveBeenCalledTimes(1);
  });
});
