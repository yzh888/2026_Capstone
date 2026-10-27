const {randomUUID}=require('node:crypto');
const {serviceFacts,providerFacts}=require('../src/ai-v3/tools/search-providers');
const {taskFields}=require('../src/ai-v3/schemas/task-state.schema');
const {validateToolResult}=require('../src/ai-v3/schemas/tool-results.schemas');
const {publicResponseSchema}=require('../src/ai-v3/schemas/public-response.schema');
const {recommendationDecisionSchema}=require('../src/ai-v3/schemas/recommendation-decision.schema');
const {validateGrounding}=require('../src/ai-v3/services/grounding.service');
const {mapResponse}=require('../src/ai-v3/services/response-mapper');

// Synthetic owned ledger and current rows: real tool validators, grounding and
// mapper run here. No database, model, provider, or HTTP client is instantiated.
function fixture(){
  const stamp='2035-01-01T00:00:00.000Z',now=Date.parse(stamp),hash='a'.repeat(64);
  const scope={user_id:randomUUID(),conversation_id:randomUUID(),turn_id:randomUUID(),task_revision:7};
  const category=randomUUID(),locationId=randomUUID(),areaId=randomUUID();
  const state={problem_description:'Repair a faucet',category_ids:[category],location_ref:'synthetic-location',
    budget_min_minor:null,budget_max_minor:null,currency:null,starts_at:null,ends_at:null,timezone:null,
    urgency:null,needs:[{id:'faucet',description:'Repair my faucet',importance:'preference'}],
    require_schedule_overlap:false,verified_only:false,source_refs:[],metadata:{revision:7}};
  state.metadata.field_status=Object.fromEntries(taskFields.map(f=>[f,'unknown']));
  const row={provider_id:randomUUID(),service_id:randomUUID(),business_name:'[TEST] Provider',profile_description:'Different provider profile',
    experience_years:0,verification_status:'unverified',rating_average:'0.00',rating_count:0,
    title:'[TEST] Faucet repair',description:'  [TEST] Provider-reported faucet repairs.\nAsk for a quote.  ',skills:['Faucet repair'],
    category_id:category,category_name:'Plumbing',category_slug:'plumbing',price_minor:'900719925474099301',currency:'TRY',
    provider_updated_at:new Date(stamp),service_updated_at:new Date(stamp),category_updated_at:new Date(stamp)};
  const area={id:areaId,provider_id:row.provider_id,location_id:locationId,radius_km:2,latitude:0,longitude:0,updated_at:new Date(stamp)};
  const location={latitude:0,longitude:0,source_updated_at:stamp}; // Synthetic geometry, no geographic claim.
  const results=[];
  function envelope(name,build){
    const evidence=[];
    const ctx={fact(path,value,source,status='database_record'){
      const id=randomUUID();
      evidence.push({id,provider_id:source.provider,service_id:source.service,source_table:source.table,
        source_record_id:source.id,source_updated_at:source.updated?.toISOString()??null,
        fact_path:path,fact_value:value,epistemic_status:path==='/service/description'?'provider_reported':status,query_context_hash:hash});
      return id;
    }};
    const data=build(ctx);
    const result=validateToolResult({tool_event_id:randomUUID(),tool_name:name,tool_version:'ai-v3-tools-v1',status:'ok',
      task_revision:7,observed_at:stamp,expires_at:'2035-01-01T00:05:00.000Z',data,evidence,error:null});
    results.push(result);return result;
  }
  const search=envelope('search_providers',ctx=>{
    const service=serviceFacts(row,ctx),evidence_ids=providerFacts(row,ctx,row.service_id);
    const source={provider:row.provider_id,service:row.service_id,table:'provider_service_areas',id:areaId};
    evidence_ids.push(ctx.fact('/coverage/distance_km',{value:0,formula_version:'haversine-v1',location_ref:state.location_ref,
      requested_location:{location_id:locationId,...location},area:{area_id:areaId,radius_km:2,
        centre:{location_id:locationId,...location}}},source,'derived'));
    evidence_ids.push(ctx.fact('/coverage/radius_km',2,source),ctx.fact('/coverage/coverage',true,source,'derived'));
    for(const [field,value] of [['id',locationId],['country_code','TR'],['city','Test city'],['district',null]]){
      evidence_ids.push(ctx.fact('/location/'+field,value,{provider:row.provider_id,service:row.service_id,table:'locations',id:locationId,updated:new Date(stamp)}));
    }
    return {candidates:[{provider_id:row.provider_id,business_name:row.business_name,experience_years:0,verification_status:'unverified',
      rating_average:0,rating_count:0,service,evidence_ids,service_area:{area_id:areaId,location_id:locationId,country_code:'TR',city:'Test city',district:null,
        distance_km:0,radius_km:2,coverage:true,distance_basis:'service_area_centre',location_precision:'area_centre'}}],
      next_cursor:null,has_more:false,truncated:false,query_context_hash:hash,coverage:'eligible_database_subset'};
  });
  const details=envelope('get_provider_details',ctx=>({providers:[{provider_id:row.provider_id,business_name:row.business_name,
    profile_description:row.profile_description,experience_years:0,verification_status:'unverified',rating_average:0,rating_count:0,
    services:[serviceFacts(row,ctx)],evidence_ids:providerFacts(row,ctx,null,true)}],missing_provider_ids:[],missing_service_ids:[]}));
  const facts=new Map(results.flatMap(r=>r.evidence.map(f=>[f.id,f])));
  const candidate=search.data.candidates[0];
  const ledger={context:scope,results,facts,candidates:new Map([[row.provider_id+':'+row.service_id,candidate]])};
  const titleFact=details.evidence.find(f=>f.fact_path==='/service/title');
  const decision={status:'recommendations',clarification:null,recommendations:[{provider_id:row.provider_id,service_id:row.service_id,
    rationales:[{need_id:'faucet',relation:'possible_fit',evidence_ids:[titleFact.id]}],caveat_codes:[]}]};
  const input={scope,state,ledger,currentRows:[row],coverageRows:[area],location,now};
  return {decision,input,row,details,render(){return mapResponse(decision,validateGrounding(decision,input),state,'test-prompt');}};
}

test('maps the exact matching validated service description, never rationale or profile text',()=>{
  const f=fixture(),response=f.render(),card=response.recommendations[0];
  expect(card.service.description).toBe(f.row.description);
  expect(card.service.description).not.toBe(card.rationales[0].text);
  expect(card.service.description).not.toBe(f.row.profile_description);
  expect(card).toMatchObject({provider_id:f.row.provider_id,service_id:f.row.service_id,rank:1,
    verification_status:'unverified',rating:{average:null,count:0},availability:null,
    service:{reference_price:{minor:'900719925474099301',currency:'TRY',semantics:'reference'}}});
  expect(card.caveats.map(c=>c.code)).toEqual(['reference_price_only','quote_required','distance_to_area_centre','approximate_location','no_reviews','capability_provider_reported']);
  expect(card.evidence_ids).toEqual(expect.arrayContaining(f.details.data.providers[0].services[0].evidence_ids));
  expect(response.task_revision).toBe(7);
  expect(card.observed_at).toBe('2035-01-01T00:00:00.000Z');expect(card.expires_at).toBe('2035-01-01T00:05:00.000Z');
});

test('description is the only public delta; selection order and all other facts stay exact',()=>{
  const f=fixture(),grounded=validateGrounding(f.decision,f.input);
  const second=structuredClone(grounded.selected[0]);
  second.provider.provider_id=randomUUID();second.service.service_id=randomUUID();second.service.description='[TEST] Second description';
  grounded.selected.push(second);
  const current=mapResponse(f.decision,grounded,f.input.state,'test-prompt');
  const legacy=structuredClone(grounded);legacy.selected.forEach(item=>delete item.service.description);
  const expected=mapResponse(f.decision,legacy,f.input.state,'test-prompt');
  current.recommendations.forEach(c=>delete c.service.description);
  // Explicitly model the old persisted JSON shape, where undefined is omitted.
  expect(JSON.parse(JSON.stringify(current))).toEqual(JSON.parse(JSON.stringify(expected)));
  expect(current.recommendations.map(c=>c.service_id)).toEqual([f.row.service_id,second.service.service_id]);
});

test('old saved responses without description remain valid without manufacturing one',()=>{
  const response=fixture().render();delete response.recommendations[0].service.description;
  const saved=publicResponseSchema.parse(JSON.parse(JSON.stringify(response)));
  expect(saved.recommendations[0].service).not.toHaveProperty('description');
});

test.each(['x','x'.repeat(6000)])('accepts bounded provider text verbatim (length %#)',description=>{
  const response=fixture().render();response.recommendations[0].service.description=description;
  expect(publicResponseSchema.parse(response).recommendations[0].service.description).toBe(description);
});
test.each(['',' \n ',null,42,{},'x'.repeat(6001)])('rejects invalid description %#',description=>{
  const response=fixture().render();response.recommendations[0].service.description=description;
  expect(publicResponseSchema.safeParse(response).success).toBe(false);
});
test('keeps service DTO and model selections strict',()=>{
  const f=fixture(),response=f.render();response.recommendations[0].service.description_source='model';
  expect(publicResponseSchema.safeParse(response).success).toBe(false);
  f.decision.recommendations[0].description='Model-invented description';
  expect(recommendationDecisionSchema.safeParse(f.decision).success).toBe(false);
});
test.each(['current row changed','wrong service','foreign turn','expired details'])('rejects ungrounded description: %s',kind=>{
  const f=fixture();
  if(kind==='current row changed')f.row.description='Changed since observation';
  if(kind==='wrong service')f.decision.recommendations[0].service_id=randomUUID();
  if(kind==='foreign turn')f.input.scope={...f.input.scope,turn_id:randomUUID()};
  if(kind==='expired details')f.input.now=Date.parse('2035-01-01T00:05:00.001Z');
  expect(()=>f.render()).toThrow();
});
test('rejects detail text that does not match its service description evidence',()=>{
  const f=fixture();f.details.data.providers[0].services[0].description='Unsupported detail text';
  expect(()=>f.render()).toThrow(/Missing or mismatched field evidence/);
});
