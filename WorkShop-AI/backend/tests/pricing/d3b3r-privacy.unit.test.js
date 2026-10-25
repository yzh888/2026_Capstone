'use strict';
const {fixture:ownedFixture}=require('./v3-pricing-fixture');
const {fixture:composedFixture,response,call}=require('./d3b2-fixture');
const {setup}=require('./d3a-fixture');
const {uuid,clone}=require('./helpers');
const {modelTaskView,modelInputContext}=require('../../src/ai-v3/llm/model-task-view');
const {createContextBuilder,nativeTools}=require('../../src/ai-v3/llm/context-builder');
const {projectModelObservation}=require('../../src/ai-v3/llm/model-observation');
const {publicTaskState}=require('../../src/ai-v3/schemas/location-authority.schema');
const {createToolEventRepository,LEGACY_EVIDENCE_SQL}=require('../../src/ai-v3/repositories/tool-event.repository');
const {registry}=require('../../src/ai-v3/tools/registry');
const {loadEvidenceLedger,toolContext}=require('../../src/ai-v3/orchestration/evidence-ledger');
const {requestHash}=require('../../src/ai-v3/orchestration/conversation-state');
const {validateToolResult}=require('../../src/ai-v3/schemas/tool-results.schemas');
const {bindModelTask}=require('../../src/ai-v3/tools/bind-model-task');
const {requireRetrievalState}=require('../../src/ai-v3/services/eligibility.service');
const {searchProviders}=require('../../src/ai-v3/tools/search-providers');
const {createCatalogRepository}=require('../../src/ai-v3/repositories/catalog.repository');
const {createPricingIntegration,isPricingIntegration}=require('../../src/ai-v3/services/pricing-runtime-integration');
const six=['get_service_categories','resolve_location','update_task_state','search_providers','get_provider_details','check_provider_availability'];
const noStructuredLocation=value=>{
  const text=JSON.stringify(value);expect(text).not.toMatch(/latitude|longitude|source_id|location_id|source_refs|point:|loc:[a-f0-9-]+:/);
};

describe('model projection removes stored geographic secrets without editing authority',()=>{
  test.each(['active','pending','unconfirmed'].flatMap(status=>['database_location','user_selected_coordinates'].map(source=>[status,source])))('%s %s is coarse and detached', (status,source)=>{
    const f=ownedFixture(),state=clone(f.state);state.metadata.location_authority.status=status;
    state.metadata.location.source=source;
    if(source==='user_selected_coordinates'){
      state.location_ref='point:41.1234567:29.7654321:synthetic-signature';state.metadata.location.ref=state.location_ref;
      state.metadata.location.source_id=null;
    }
    const before=clone(state),view=modelTaskView(state);noStructuredLocation(view);
    expect(view.location_selection).toBeNull();expect(view.metadata.location).toEqual({source,precision:'area_centre',country_code:'TR',city:'Synthetic city',district:'Synthetic district'});
    expect(view.metadata.location_authority).toEqual({status,revision:1});expect(view.metadata.revision).toBe(1);expect(view.needs).toEqual(state.needs);
    view.metadata.location.city='model edit';expect(state).toEqual(before);
  });
  test('no location remains null without inventing a coordinate or authority',()=>{
    const f=ownedFixture();f.state.metadata.location=null;f.state.location_ref=null;
    const view=modelTaskView(f.state);expect(view.metadata.location).toBeNull();expect(view.location_selection).toBeNull();
  });
  test.each([
    ['database',{location_id:uuid(8004),precision:'area_centre',label:'Synthetic exact private address'}],
    ['point',{latitude:41.1234567,longitude:29.7654321,precision:'user_point',label:'Synthetic exact private address'}],
  ])('structured current_form hides exact %s selection payload',(_kind,location)=>{
    const form={category_id:uuid(1),location,timezone:'Australia/Sydney',budget_max_minor:1234},before=clone(form),view=modelInputContext(form);
    expect(view).toEqual({...form,location:{precision:location.precision}});noStructuredLocation(view);
    expect(JSON.stringify(view)).not.toContain(location.label);expect(form).toEqual(before);
  });
  test('absent form remains null',()=>{expect(modelInputContext(null)).toBeNull();});
  test('update_task_state tool observation uses the same private-location projection',()=>{
    const f=ownedFixture(),before=clone(f.state),result=validateToolResult({tool_event_id:uuid(9200),tool_name:'update_task_state',tool_version:'ai-v3-tools-v1',
      status:'ok',task_revision:1,observed_at:f.clock(),expires_at:'2026-10-20T00:05:00.000Z',
      data:{accepted:true,revision:1,task_state:f.state,field_status:[],missing_fields:[],invalid_fields:[]},evidence:[],error:null});
    const view=projectModelObservation(result);noStructuredLocation(view.data.task_state);expect(f.state).toEqual(before);
    expect(result.data.task_state.metadata.location.latitude).toBe(41);
  });
});

function contextFixture(point=false){
  const f=ownedFixture(),original=f.client.query.getMockImplementation();
  f.turn.structured_content.context={location:point?{latitude:41.1234567,longitude:29.7654321,precision:'user_point',label:'Synthetic private address'}:
    {location_id:uuid(8004),precision:'area_centre'}};
  f.client.query.mockImplementation(async(sql,p=[])=>{
    if(sql.includes('FROM locations WHERE id='))return {rows:p[0]===uuid(8004)&&p[1]===f.owner.user_id?[{id:uuid(8004),latitude:'41',longitude:'29',
      country_code:'TR',city:'Synthetic city',district:'Synthetic district',updated_at:new Date('2026-10-19T00:00:00Z')}]:[]};
    if(sql.includes("role='assistant' OR"))return {rows:[]};
    return original(sql,p);
  });
  f.build=()=>createContextBuilder({transaction:work=>work(f.client),locationService:f.locationService})(f.scope);return f;
}
test.each([false,true])('actual context builder redacts database/point form=%s while internal values remain exact',async point=>{
  const f=contextFixture(point),before=clone(f.state),form=clone(f.turn.structured_content.context);
  const out=await f.build();noStructuredLocation(out.modelContext);expect(out.modelContext.current_user.trusted_input_context.form.location).toEqual({precision:point?'user_point':'area_centre'});
  expect(out.modelContext.current_user.trusted_input_context.reference.selection).toBe('current_form');
  expect(out.state.metadata.location).toEqual(before.metadata.location);expect(f.turn.structured_content.context).toEqual(form);
});
test.each(['user_id','conversation_id'])('model context still rejects foreign %s',async field=>{
  const f=contextFixture();f.scope[field]=uuid(9999);await expect(f.build()).rejects.toThrow();
});
test('foreign private database location cannot supply a trusted form',async()=>{
  const f=contextFixture();f.turn.structured_content.context.location.location_id=uuid(9999);
  await expect(f.build()).rejects.toMatchObject({code:'INVALID_AI_INPUT'});
});
test('catalog privacy predicate and correct user remain the geographic authorization boundary',async()=>{
  const f=contextFixture(),catalog=createCatalogRepository();
  expect(await catalog.location(uuid(8004),f.owner.user_id,f.client)).toMatchObject({latitude:'41',longitude:'29'});
  expect(await catalog.location(uuid(8004),uuid(9999),f.client)).toBeNull();
  const sql=f.client.query.mock.calls.find(([sql])=>sql.includes('FROM locations WHERE id='))[0];
  expect(sql).toContain("visibility='public' OR owner_user_id=$2");
});
test('backend exact point and conversation-bound reference survive model redaction',async()=>{
  const f=ownedFixture(),point={latitude:41.1234567,longitude:29.7654321},reference=f.locationService.issuePoint(point,f.scope);
  const resolved=await f.locationService.resolveReference(reference,f.scope,f.catalog,f.client);
  expect(resolved).toMatchObject(point);await expect(f.locationService.resolveReference(reference,{...f.scope,conversation_id:uuid(9999)},f.catalog,f.client)).rejects.toThrow();
  f.state.location_ref=reference;Object.assign(f.state.metadata.location,{...resolved});
  noStructuredLocation(modelTaskView(f.state));expect(f.state.metadata.location).toMatchObject(point);
});
test('existing current_form binder uses original exact input without asking model for coordinates',async()=>{
  const f=ownedFixture(),point={latitude:41.1234567,longitude:29.7654321,precision:'user_point'};
  f.turn.structured_content.context={location:point};const {location_ref,source_refs,metadata,...task}=clone(f.state);
  const args=await bindModelTask({...task,location_selection:'current_form'}, {scope:f.scope,state:f.state,turn:f.turn,client:f.client,
    catalog:f.catalog,locationService:f.locationService,ledger:{results:[]},checkDeadline:()=>{}});
  const actual=await f.locationService.resolveReference(args.task.location_ref,f.scope,f.catalog,f.client);
  expect(actual.latitude).toBe(point.latitude);expect(actual.longitude).toBe(point.longitude);expect(args.expected_revision).toBe(1);
});
test.each(['pending','unconfirmed'])('redaction does not authorize %s location for provider retrieval',async status=>{
  const f=ownedFixture();f.state.metadata.location_authority.status=status;f.state.metadata.location_authority.active_ref=null;
  modelTaskView(f.state);
  await expect(requireRetrievalState(f.state,{}, {scope:f.scope,state:f.state,turn:f.turn,client:f.client,catalog:f.catalog})).rejects.toMatchObject({code:'TASK_INFORMATION_REQUIRED'});
});

function restrictedFixture(){
  const f=ownedFixture(),original=f.client.query.getMockImplementation(),rows=[];let privateLoads=0;
  const privateRow={id:uuid(9400),conversation_id:f.scope.conversation_id,turn_id:f.scope.turn_id,tool_name:'get_market_price_insights'};
  Object.defineProperty(privateRow,'result',{get(){privateLoads++;throw Error('Private aggregate must not materialize');}});rows.push(privateRow);
  f.client.query.mockImplementation(async(sql,p=[])=>{
    if(sql!==LEGACY_EVIDENCE_SQL)return original(sql,p);
    if(p[2]!==f.owner.user_id)return {rows:[]};
    // Explicit SQL-shaped fake; actual PostgreSQL execution remains a separate gate.
    return {rows:rows.filter(r=>r.conversation_id===p[0]&&r.turn_id===p[1]&&six.includes(r.tool_name))
      .map(r=>Object.fromEntries(['id','conversation_id','turn_id','tool_name','tool_version','task_revision','arguments','status','result'].map(k=>[k,r[k]])))};
  });return {...f,rows,privateLoads:()=>privateLoads};
}
test('fixed legacy evidence SQL projects only necessary columns and the closed original six names',()=>{
  expect(LEGACY_EVIDENCE_SQL).not.toMatch(/SELECT\s+\*|e\.\*/i);expect(LEGACY_EVIDENCE_SQL).toContain('c.user_id=$3');
  expect(LEGACY_EVIDENCE_SQL).toContain('e.conversation_id=$1');expect(LEGACY_EVIDENCE_SQL).toContain('e.turn_id=$2');expect(LEGACY_EVIDENCE_SQL).toContain("m.role='user'");
  const names=[...LEGACY_EVIDENCE_SQL.matchAll(/'(get_service_categories|resolve_location|update_task_state|search_providers|get_provider_details|check_provider_availability)'/g)].map(v=>v[1]);
  expect(names).toEqual(six);expect(Object.keys(registry)).toEqual(six);expect(LEGACY_EVIDENCE_SQL).not.toContain('get_market_price_insights');
});
test('restricted repository does not touch original_capture or the broad private listing',async()=>{
  const f=restrictedFixture(),repository=createToolEventRepository();repository.list=jest.fn(()=>{throw Error('Broad list forbidden');});
  const ledger=await loadEvidenceLedger(f.scope,repository,f.client,Date.parse(f.clock()));
  expect(f.privateLoads()).toBe(0);expect(repository.list).not.toHaveBeenCalled();expect(ledger.facts.size).toBe(0);expect(ledger.candidates.size).toBe(0);
  const query=f.client.query.mock.calls.find(([sql])=>sql===LEGACY_EVIDENCE_SQL);expect(query[1]).toEqual([f.scope.conversation_id,f.scope.turn_id,f.scope.user_id]);
});
test.each(['user_id','conversation_id','turn_id'])('restricted SQL parameters isolate foreign %s',async field=>{
  const f=restrictedFixture(),scope={...f.scope,[field]:uuid(9999)};
  expect(await createToolEventRepository().listLegacyEvidence(scope,f.client)).toEqual([]);expect(f.privateLoads()).toBe(0);
});
test('legacy reader requires an explicit client and has no fallback to application pools',async()=>{
  await expect(createToolEventRepository().listLegacyEvidence(ownedFixture().scope)).rejects.toThrow('Owned evidence client required');
});
test('ledger refuses an unadapted private listing interface instead of silently falling back',async()=>{
  const f=restrictedFixture(),repository=createToolEventRepository();delete repository.listLegacyEvidence;
  repository.list=jest.fn(()=>{throw Error('Broad list forbidden');});
  await expect(loadEvidenceLedger(f.scope,repository,f.client)).rejects.toThrow();expect(repository.list).not.toHaveBeenCalled();
});
test('malformed current six-tool evidence still fails the existing closed validator',async()=>{
  const f=restrictedFixture();f.rows.push({id:uuid(9588),conversation_id:f.scope.conversation_id,turn_id:f.scope.turn_id,tool_name:'get_service_categories',
    tool_version:'ai-v3-tools-v1',task_revision:1,arguments:{cursor:null,limit:20},status:'completed',result:{unexpected:'invalid'}});
  await expect(loadEvidenceLedger(f.scope,createToolEventRepository(),f.client,Date.parse(f.clock()))).rejects.toThrow();expect(f.privateLoads()).toBe(0);
});
test('explicit public resolver observation retains its approved public selector and coordinates',async()=>{
  const f=ownedFixture(),evidence=[],stamp=new Date(f.clock()),row={id:uuid(9700),country_code:'TR',city:'Synthetic public city',district:null,latitude:'40',longitude:'28',updated_at:stamp};
  const output=await require('../../src/ai-v3/tools/resolve-location').resolveLocation({country_code:'TR',city:row.city,district:null,limit:10},
    {scope:f.scope,client:f.client,locationService:f.locationService,catalog:{locations:async()=>[row]},fact(path,value,s){
      const id=uuid(9710+evidence.length);evidence.push({id,provider_id:null,service_id:null,source_table:s.table,source_record_id:s.id,
        source_updated_at:s.updated.toISOString(),fact_path:path,fact_value:value,epistemic_status:'database_record',query_context_hash:requestHash('public resolver')});return id;
    }});
  const envelope={tool_event_id:uuid(9799),tool_name:'resolve_location',tool_version:'ai-v3-tools-v1',status:'ok',task_revision:1,
    observed_at:f.clock(),expires_at:'2026-10-20T00:05:00.000Z',data:output.data,evidence,error:null};
  const match=projectModelObservation(envelope).data.matches[0];expect(match).toMatchObject({location_id:row.id,latitude:40,longitude:28});
  expect(match.location_ref).toBeUndefined();
});
test('actual search handler and strict legacy ledger preserve candidate facts and exact geographic matching',async()=>{
  const f=restrictedFixture(),evidence=[],args={task_revision:1,category_ids:[uuid(1)],query_text:null,cursor:null,limit:20};
  const time=f.clock(),stamp=new Date(time),queryHash=requestHash(toolContext(f.scope,f.state,args));
  const row={provider_id:uuid(9500),service_id:uuid(9501),category_id:uuid(1),category_name:'Synthetic category',category_slug:'synthetic-category',
    title:'Synthetic service',description:'Synthetic repair',skills:[],price_minor:'100',currency:'TRY',service_updated_at:stamp,category_updated_at:stamp,
    provider_updated_at:stamp,business_name:'Synthetic provider',experience_years:0,verification_status:'verified',rating_average:'0',rating_count:0,
    area_id:uuid(9502),location_id:uuid(9503),radius_km:10,distance_km:0,area_latitude:41,area_longitude:29,area_location_updated_at:stamp,
    country_code:'TR',city:'Synthetic city',district:'Synthetic district'};
  const output=await searchProviders(args,{scope:f.scope,state:f.state,turn:f.turn,client:f.client,catalog:f.catalog,locationService:f.locationService,
    ledger:{lifetimeCandidates:new Set()},queryHash,cursorContext:()=>({}),checkpoint:()=>evidence.length,restore:n=>evidence.splice(n),fits:()=>true,
    providers:{search:async request=>{expect(request.location).toMatchObject({latitude:41,longitude:29});return [row];}},
    fact(path,value,s,status='database_record'){const id=uuid(9600+evidence.length);evidence.push({id,provider_id:s.provider??null,service_id:s.service??null,
      source_table:s.table,source_record_id:s.id,source_updated_at:s.updated?.toISOString()??null,fact_path:path,fact_value:value,epistemic_status:status,query_context_hash:queryHash});return id;}});
  const envelope=validateToolResult({tool_event_id:uuid(9599),tool_name:'search_providers',tool_version:'ai-v3-tools-v1',status:'ok',task_revision:1,
    observed_at:time,expires_at:'2026-10-20T00:05:00.000Z',data:output.data,evidence,error:null});
  f.rows.push({id:envelope.tool_event_id,conversation_id:f.scope.conversation_id,turn_id:f.scope.turn_id,tool_name:envelope.tool_name,
    tool_version:envelope.tool_version,task_revision:1,arguments:args,status:'completed',result:envelope});
  const ledger=await loadEvidenceLedger(f.scope,createToolEventRepository(),f.client,Date.parse(time));
  expect(ledger.candidates.size).toBe(1);expect(ledger.candidates.has(row.provider_id+':'+row.service_id)).toBe(true);expect(ledger.facts.size).toBe(evidence.length);
  expect(ledger.results.map(r=>r.tool_name)).toEqual(['search_providers']);expect(f.privateLoads()).toBe(0);
});

test('owned public history contract and legacy hash/replay stay compatible without tool-event projection',async()=>{
  const f=await composedFixture({enabled:false}),before=clone(f.owned.state);f.model.createResponse.mockResolvedValue(response({status:'unavailable',clarification:null},false));
  const out=await f.submit(),history=await f.service.get(f.scope.user_id,f.scope.conversation_id);
  expect(history.task_state).toEqual(publicTaskState(before));expect(history.task_state.metadata.location.latitude).toBe(before.metadata.location.latitude);
  expect(history.messages.find(m=>m.role==='assistant').response).toEqual(out.response);expect(f.db.turn.request_hash).toBe(requestHash(f.body));
  expect(await f.submit()).toEqual(out);expect(f.model.createResponse).toHaveBeenCalledTimes(1);expect(f.model.createResponse.mock.calls[0][0].tools).toEqual(nativeTools());
  expect(f.log.some(x=>x.text===LEGACY_EVIDENCE_SQL)).toBe(false);expect(JSON.stringify(history.messages)).not.toMatch(/original_capture|latitude|longitude/);
});
test('history ownership rejection occurs before private Task State or message listing',async()=>{
  const f=await composedFixture({enabled:false});f.messages.list.mockClear();
  await expect(f.service.get(uuid(9999),f.scope.conversation_id)).rejects.toThrow('Foreign owner');expect(f.messages.list).not.toHaveBeenCalled();
});
test('Pricing turn still uses separate capture/aggregate authority and sanitized model observations',async()=>{
  const f=await composedFixture();f.successfulModel();const out=await f.submit();
  expect(out.response.status).toBe('pricing_analysis');noStructuredLocation(JSON.parse(f.model.createResponse.mock.calls[0][0].input[0].content).server_context.working_task);
  expect(JSON.stringify(f.model.createResponse.mock.calls)).not.toMatch(/original_capture|capture_digest|source_leaf_digest|provider_user_id/);
  expect(f.shared.rows[0].result.original_capture).toBeDefined();expect(f.model.createResponse.mock.calls[0][0].tools.slice(0,6)).toEqual(nativeTools());
});
test('mixed reasoning loop uses restricted evidence after Pricing before a mocked legacy catalogue tool',async()=>{
  const f=await composedFixture();let observedRestrictedLedger=false;
  f.legacyDispatcher.dispatch.mockImplementation(async(name,args,scope)=>{
    expect(name).toBe('get_service_categories');expect(args).toEqual({});
    const ledger=await f.transaction(c=>loadEvidenceLedger(scope,f.events,c));
    expect(ledger.results).toHaveLength(0);expect(ledger.facts.size).toBe(0);observedRestrictedLedger=true;
    return validateToolResult({tool_event_id:uuid(9850),tool_name:name,tool_version:'ai-v3-tools-v1',status:'empty',task_revision:1,
      observed_at:f.clock(),expires_at:new Date(Date.parse(f.clock())+60000).toISOString(),
      data:{categories:[],has_more:false,next_cursor:null},evidence:[],error:null});
  });
  f.model.createResponse.mockImplementation(async request=>{
    const outputs=request.input.filter(i=>i.type==='function_call_output');
    if(!outputs.length)return call();if(outputs.length===1)return call('legacy_catalogue',{},'get_service_categories');
    expect(JSON.stringify(outputs)).not.toMatch(/original_capture|capture_digest|membership_digest|manifest/);
    return response({status:'unavailable',clarification:null});
  });
  expect((await f.submit()).response.status).toBe('unavailable');expect(observedRestrictedLedger).toBe(true);
  expect(f.log.some(x=>x.text===LEGACY_EVIDENCE_SQL)).toBe(true);expect(f.shared.rows[0].result.original_capture).toBeDefined();
});
test.each(['owned','user_id','conversation_id','turn_id','expired'])('Pricing-only original capture access remains bounded: %s',async kind=>{
  const f=await setup(),reserved=await f.reserve(),event=await f.complete(reserved.event.id);
  const scope={...f.scope};if(['user_id','conversation_id','turn_id'].includes(kind))scope[kind]=uuid(9999);
  if(kind==='expired')f.setTime(event.result.expires_at);
  const reader=f.repository.bind(scope,f.runtime),read=reader.sourceCapture.load(event,f.client());
  if(kind==='owned')expect(await read).toEqual(f.capture);else await expect(read).rejects.toThrow();
});
test('production Pricing remains disabled and arbitrary objects cannot gain a brand',()=>{
  expect(createPricingIntegration()).toBeNull();expect(isPricingIntegration({mode:'offline_mock'})).toBe(false);
  const previous=process.env.NODE_ENV;process.env.NODE_ENV='production';
  try{expect(()=>createPricingIntegration({mode:'offline_mock'})).toThrow();}finally{process.env.NODE_ENV=previous;}
});
