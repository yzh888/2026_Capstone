const {randomUUID}=require('node:crypto');
const {serviceFacts,providerFacts}=require('../src/ai-v3/tools/search-providers');
const {taskFields,taskStateSchema}=require('../src/ai-v3/schemas/task-state.schema');
const {validateToolResult}=require('../src/ai-v3/schemas/tool-results.schemas');
const {publicResponseSchema}=require('../src/ai-v3/schemas/public-response.schema');
const {recommendationDecisionSchema}=require('../src/ai-v3/schemas/recommendation-decision.schema');
const {validateGrounding}=require('../src/ai-v3/services/grounding.service');
const {mapResponse}=require('../src/ai-v3/services/response-mapper');
const {initialTaskState}=require('../src/ai-v3/orchestration/conversation-state');
const {bindModelTask}=require('../src/ai-v3/tools/bind-model-task');
const {updateTaskState}=require('../src/ai-v3/tools/update-task-state');
const {registry}=require('../src/ai-v3/tools/registry');
const {requireRetrievalState}=require('../src/ai-v3/services/eligibility.service');
const {LEGACY_EVIDENCE_SQL}=require('../src/ai-v3/repositories/tool-event.repository');

// Synthetic owned ledger and current rows: real tool validators, grounding and
// mapper run here. No database, model, provider, or HTTP client is instantiated.
function fixture(template=null,ownedScope=null){
  const stamp='2035-01-01T00:00:00.000Z',now=Date.parse(stamp),hash='a'.repeat(64);
  const scope=ownedScope??{user_id:randomUUID(),conversation_id:randomUUID(),turn_id:randomUUID(),task_revision:7};
  const category=template?.category_ids[0]??randomUUID(),locationId=template?.metadata.location?.source_id??randomUUID(),areaId=randomUUID();
  const state=template??{problem_description:'Repair a faucet',category_ids:[category],location_ref:'synthetic-location',
    budget_min_minor:null,budget_max_minor:null,currency:null,starts_at:null,ends_at:null,timezone:null,
    urgency:null,needs:[{id:'faucet',description:'Repair my faucet',importance:'preference'}],
    require_schedule_overlap:false,verified_only:false,source_refs:[],metadata:{revision:7}};
  if(!template)state.metadata.field_status=Object.fromEntries(taskFields.map(f=>[f,'unknown']));
  const row={provider_id:randomUUID(),service_id:randomUUID(),business_name:'[TEST] Provider',profile_description:'Different provider profile',
    experience_years:0,verification_status:'unverified',rating_average:'0.00',rating_count:0,
    title:'[TEST] Faucet repair',description:'  [TEST] Provider-reported faucet repairs.\nAsk for a quote.  ',skills:['Faucet repair'],
    category_id:category,category_name:'Plumbing',category_slug:'plumbing',price_minor:'900719925474099301',currency:'TRY',
    provider_updated_at:new Date(stamp),service_updated_at:new Date(stamp),category_updated_at:new Date(stamp)};
  const area={id:areaId,provider_id:row.provider_id,location_id:locationId,radius_km:2,latitude:template?.metadata.location?.latitude??0,longitude:template?.metadata.location?.longitude??0,updated_at:new Date(stamp)};
  const location={latitude:template?.metadata.location?.latitude??0,longitude:template?.metadata.location?.longitude??0,source_updated_at:stamp}; // Synthetic geometry, no geographic claim.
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
      task_revision:scope.task_revision,observed_at:stamp,expires_at:'2035-01-01T00:05:00.000Z',data,evidence,error:null});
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
    rationales:[{need_id:state.needs[0].id,relation:'possible_fit',evidence_ids:[titleFact.id]}],caveat_codes:[]}]};
  const input={scope,state,ledger,currentRows:[row],coverageRows:[area],location,now};
  return {decision,input,row,details,render(){return mapResponse(decision,validateGrounding(decision,input),state,'test-prompt');}};
}


const {createUnavailablePolicy,createOwnedUnavailablePolicy}=require('../src/ai-v3/services/unavailable-policy.service');
const {createReasoningLoop}=require('../src/ai-v3/orchestration/reasoning-loop');
const {getAiV3RuntimeConfig}=require('../src/ai-v3/config/env');
const wrapped=decision=>({status:'completed',output:[{type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:JSON.stringify(decision)}]}]});
const unavailable={status:'unavailable',clarification:null,recommendations:[],unavailable_reason:null};
test.each([false,true])('unsupported unavailable repairs to real Grounding-validated recommendation; Pricing=%s',async enhanced=>{
 let pricing=null,pricingRequest=null,pf=null,f;
 if(enhanced){pf=await require('./pricing/d3b2-fixture').fixture({production:false});const start=await pf.start();pricing=pf.integration;pricingRequest=start.ticket;f=fixture(pf.db.turn.task_snapshot,{user_id:start.scope.user_id,conversation_id:start.scope.conversation_id,turn_id:start.scope.turn_id,task_revision:pf.db.turn.task_snapshot.metadata.revision});}
 else f=fixture();
 const cfg=pf?.config??getAiV3RuntimeConfig({AI_V3_ENABLED:'true',AI_V3_MODEL:'gpt-6-luna',AI_V3_API_KEY:'unused-scripted',AI_V3_REFERENCE_SECRET:'ab'.repeat(32)});
 const events=[],requests=[],grounded=[];const policy=createUnavailablePolicy({mode:'enforced',loadEvidence:async scope=>({scope,retrieval_errors:[]})});
 const run=createReasoningLoop({config:cfg,pricingIntegration:pricing,unavailablePolicy:policy,dispatcher:{},
  getContext:pf?.getContext??(async()=>({state:f.input.state,turn:{body:'Repair my faucet',client_request_id:randomUUID()},modelContext:{}})),
  client:{createResponse:async request=>{requests.push(request);const d=requests.length===1?unavailable:{...f.decision,unavailable_reason:null};return wrapped(enhanced?{decision:d}:d);}},
  validateDecision:async decision=>{const result=validateGrounding(decision,f.input);grounded.push(result);return result;},emit:(name,data)=>events.push({name,data})});
 const result=await run({scope:f.input.scope,deadline:pf?new Date(pf.db.turn.execution_metadata.deadline_at):new Date(Date.now()+30000),signal:new AbortController().signal,...(pricingRequest?{pricingRequest}:{})}).catch(error=>{throw new Error(error.code+' '+JSON.stringify(events.map(e=>({name:e.name,code:e.data.code}))));});
 expect(result.decision.status).toBe('recommendations');expect(requests).toHaveLength(2);expect(requests[1].mode).toBe('terminal');expect(requests[1].tools).toBeUndefined();expect(grounded).toHaveLength(1);
 expect(events.filter(e=>e.name==='unavailable_policy_repair_requested')).toHaveLength(1);expect(result.metadata.prompt_version).toContain('unavailable-policy-v1');
 // Repeat real validation as finalization does; public DTO strips internal reason.
 const final=mapResponse(result.decision,validateGrounding(result.decision,f.input),f.input.state,result.metadata.prompt_version);
 expect(publicResponseSchema.parse(final).recommendations).toHaveLength(1);expect(final).not.toHaveProperty('unavailable_reason');
});
test('policy repair cannot bypass missing Details Grounding or obtain a second budget',async()=>{
 const f=fixture();f.input.ledger.results=f.input.ledger.results.filter(r=>r.tool_name!=='get_provider_details');const requests=[];
 const policy=createUnavailablePolicy({mode:'enforced',loadEvidence:async scope=>({scope,retrieval_errors:[]})});
 const cfg=getAiV3RuntimeConfig({AI_V3_ENABLED:'true',AI_V3_MODEL:'gpt-6-luna',AI_V3_API_KEY:'unused-scripted',AI_V3_REFERENCE_SECRET:'ab'.repeat(32)});
 const run=createReasoningLoop({config:cfg,unavailablePolicy:policy,dispatcher:{},getContext:async()=>({state:f.input.state,turn:{},modelContext:{}}),
  client:{createResponse:async r=>{requests.push(r);return wrapped(requests.length===1?unavailable:{...f.decision,unavailable_reason:null});}},validateDecision:d=>validateGrounding(d,f.input)});
 await expect(run({scope:f.input.scope,deadline:new Date(Date.now()+30000),signal:new AbortController().signal})).rejects.toMatchObject({code:'RECOMMENDATION_GROUNDING_FAILED'});
 expect(requests).toHaveLength(2);
});

const toolResponse = (name, id, args) => ({
  status: 'completed',
  output: [{
    type: 'function_call',
    name,
    call_id: id,
    status: 'completed',
    arguments: JSON.stringify(args),
  }],
});

test('old revision Grounding errors cannot justify unavailable after a trusted task update', async () => {
  const ownerScope = {
    user_id: randomUUID(),
    conversation_id: randomUUID(),
    turn_id: randomUUID(),
  };
  const oldMessageId = randomUUID();
  const categoryId = randomUUID();
  const locationId = randomUUID();
  let state = initialTaskState();
  Object.assign(state, {
    problem_description: 'Repair my faucet',
    category_ids: [categoryId],
    location_ref: 'synthetic-location',
    needs: [{ id: 'faucet', description: 'Repair my faucet', importance: 'preference' }],
    require_schedule_overlap: true,
  });
  Object.assign(state.metadata.field_status, {
    problem_description: 'inferred',
    category_ids: 'user_confirmed',
    location_ref: 'user_confirmed',
    needs: 'inferred',
    require_schedule_overlap: 'user_confirmed',
  });
  state.metadata.location = {
    ref: 'synthetic-location',
    source: 'database_location',
    precision: 'area_centre',
    source_id: locationId,
    latitude: 0,
    longitude: 0,
    country_code: 'TR',
    city: 'Test city',
    district: null,
  };
  state.metadata.location_authority = {
    status: 'active',
    revision: 1,
    source_message_id: oldMessageId,
    source_sequence_no: 1,
    quotes: ['Service at Test city'],
    kind: 'structured',
    target_location_id: locationId,
    active_ref: 'synthetic-location',
    clarification_message_id: null,
  };
  state.source_refs = [
    { field: 'location_ref', message_id: oldMessageId, quote: 'Service at Test city' },
    {
      field: 'require_schedule_overlap',
      message_id: oldMessageId,
      quote: 'Require published schedule overlap',
    },
    { field: 'category_ids', message_id: oldMessageId, quote: 'Repair my faucet' },
    { field: 'needs', message_id: oldMessageId, quote: 'Repair my faucet' },
  ];
  state = taskStateSchema.parse(state);

  const currentMessage = {
    id: ownerScope.turn_id,
    role: 'user',
    body: 'Schedule overlap is optional',
    sequence_no: 2,
    structured_content: { context: null },
  };
  const oldMessage = {
    id: oldMessageId,
    role: 'user',
    body: 'Repair my faucet. Require published schedule overlap. Service at Test city',
    sequence_no: 1,
    structured_content: {
      context: { category_id: categoryId, location: { location_id: locationId } },
    },
  };
  const messages = [currentMessage, oldMessage];
  const events = [];
  const requests = [];
  const scopes = [];
  const groundingFailures = [];
  const updates = [];
  const client = {
    query: jest.fn(async (sql, args) => {
      if (sql.includes('FROM users')) {
        return { rows: [{ id: ownerScope.user_id, account_status: 'active', roles: ['customer'] }] };
      }
      if (sql.includes('FROM ai_conversations c JOIN ai_messages m')) {
        expect(args).toEqual([ownerScope.conversation_id, ownerScope.user_id, ownerScope.turn_id]);
        return { rows: [{ task_snapshot: state }] };
      }
      if (sql === LEGACY_EVIDENCE_SQL) {
        expect(args).toEqual([ownerScope.conversation_id, ownerScope.turn_id, ownerScope.user_id]);
        scopes.push({ ...ownerScope, task_revision: state.metadata.revision });
        return { rows: [] };
      }
      if (sql.includes('FROM ai_messages') && sql.includes('id=$2')) {
        return { rows: messages.filter(message => message.id === args[1]) };
      }
      if (sql.includes('FROM ai_messages')) {
        return { rows: messages };
      }
      throw new Error('Unexpected synthetic query');
    }),
  };
  const policy = createOwnedUnavailablePolicy({ transaction: work => work(client) });
  let evidence = fixture(state, { ...ownerScope, task_revision: 0 });
  let updatedEvidence = null;
  const proposal = Object.fromEntries(taskFields.map(field => {
    const value = state[field];
    return [field, Array.isArray(value) ? [] : typeof value === 'boolean' ? false : null];
  }));
  delete proposal.location_ref;
  proposal.location_selection = null;
  const config = getAiV3RuntimeConfig({
    AI_V3_ENABLED: 'true',
    AI_V3_MODEL: 'gpt-6-luna',
    AI_V3_API_KEY: 'unused-scripted',
    AI_V3_REFERENCE_SECRET: 'ab'.repeat(32),
  });
  const run = createReasoningLoop({
    config,
    unavailablePolicy: policy,
    getContext: async () => ({ state, turn: currentMessage, modelContext: {} }),
    client: {
      createResponse: async request => {
        requests.push(request);
        switch (requests.length) {
          case 1:
            return wrapped({ ...evidence.decision, unavailable_reason: null });
          case 2:
            return toolResponse('update_task_state', 'relax_overlap', { task: proposal });
          case 3:
            return toolResponse('search_providers', 'fresh_search', {
              category_ids: [categoryId],
              query_text: null,
            });
          case 4:
            return toolResponse('get_provider_details', 'fresh_details', {
              provider_ids: [updatedEvidence.row.provider_id],
              service_ids: [updatedEvidence.row.service_id],
            });
          case 5:
            return wrapped({
              status: 'unavailable',
              clarification: null,
              recommendations: [],
              unavailable_reason: 'EVIDENCE_VALIDATION_FAILED',
            });
          case 6:
            return wrapped({ ...updatedEvidence.decision, unavailable_reason: null });
          default:
            throw new Error('Unexpected extra model attempt');
        }
      },
    },
    dispatcher: {
      dispatch: async (name, args, scope) => {
        registry[name].modelArguments.parse(args);
        if (name === 'search_providers' || name === 'get_provider_details') {
          await requireRetrievalState(state, args, {
            state,
            scope,
            turn: currentMessage,
            client,
            catalog: { activeCategories: async () => [{ id: categoryId }] },
          });
        }
        if (name === 'update_task_state') {
          const ctx = {
            state,
            scope,
            turn: currentMessage,
            client,
            catalog: { activeCategories: async () => [{ id: categoryId }] },
            ledger: evidence.input.ledger,
            locationService: {
              resolveReference: async () => ({
                ...state.metadata.location,
                source_updated_at: '2035-01-01T00:00:00.000Z',
              }),
            },
            checkDeadline: () => {},
            fail: code => { throw new Error(code); },
          };
          const bound = await bindModelTask(args.task, ctx);
          registry[name].arguments.parse(bound);
          const result = await updateTaskState(bound, ctx);
          expect(result.data.accepted).toBe(true);
          expect(result.workingState.require_schedule_overlap).toBe(false);
          state = result.workingState;
          updates.push({
            revision: state.metadata.revision,
            require_schedule_overlap: state.require_schedule_overlap,
          });
          updatedEvidence = fixture(state, { ...ownerScope, task_revision: 1 });
          return {
            tool_event_id: randomUUID(),
            tool_name: name,
            tool_version: 'ai-v3-tools-v1',
            status: 'ok',
            task_revision: scope.task_revision,
            observed_at: '2035-01-01T00:00:00.000Z',
            expires_at: '2035-01-01T00:05:00.000Z',
            data: result.data,
            evidence: [],
            error: null,
          };
        }
        if (name === 'search_providers') {
          return updatedEvidence.input.ledger.results.find(result => result.tool_name === name);
        }
        if (name === 'get_provider_details') {
          evidence = updatedEvidence;
          return updatedEvidence.input.ledger.results.find(result => result.tool_name === name);
        }
        throw new Error('Unexpected tool');
      },
    },
    validateDecision: async (decision, scope) => {
      try {
        await requireRetrievalState(state, {}, {
          state,
          scope,
          turn: currentMessage,
          client,
          catalog: { activeCategories: async () => [{ id: categoryId }] },
        });
        return validateGrounding(decision, evidence.input);
      } catch (error) {
        groundingFailures.push({
          revision: scope.task_revision,
          codes: error.issues?.map(issue => issue.code),
        });
        throw error;
      }
    },
    emit: (name, data) => events.push({ name, data }),
  });
  const output = await run({
    scope: ownerScope,
    deadline: new Date(Date.now() + 30000),
    signal: new AbortController().signal,
  });
  expect(groundingFailures).toEqual([{ revision: 0, codes: ['AVAILABILITY_EVIDENCE_REQUIRED'] }]);
  expect(updates).toEqual([{ revision: 1, require_schedule_overlap: false }]);
  expect(validateGrounding(updatedEvidence.decision, updatedEvidence.input).selected).toHaveLength(1);
  expect(scopes).toEqual([{ ...ownerScope, task_revision: 1 }]);
  expect(output.decision.status).toBe('recommendations');
  expect(requests).toHaveLength(6);
  expect(requests[5].mode).toBe('terminal');
  expect(requests[5].tools).toBeUndefined();
  expect(events.filter(event => event.name === 'unavailable_policy_accepted')).toHaveLength(0);
  expect(events.filter(event => event.name === 'unavailable_policy_rejected')).toHaveLength(1);
  expect(events.filter(event => event.name === 'unavailable_policy_repair_requested')).toHaveLength(1);
});
