const {randomUUID}=require('node:crypto');
const {taskFields,taskStateSchema}=require('../../src/ai-v3/schemas/task-state.schema');
const {modelToolArgumentSchemas,toolArgumentSchemas}=require('../../src/ai-v3/schemas/tool-arguments.schemas');
const {bindModelTask}=require('../../src/ai-v3/tools/bind-model-task');
const {updateTaskState}=require('../../src/ai-v3/tools/update-task-state');
const firstText="I'm in Kadıköy, Istanbul. I need someone who can repair a kitchen faucet.";
const secondText='Actually, the kitchen faucet only leaks when I turn it off. Please update my repair requirements and reconsider whether the same provider is suitable. The location is still Kadıköy, Istanbul.';
const symptom='the kitchen faucet only leaks when I turn it off';
const basic={id:'basic_service',description:'repair a kitchen faucet',importance:'preference'};
const leak={id:'leak_when_off',description:symptom,importance:'preference'};
function fixture(){
  const ids={owner:randomUUID(),conversation:randomUUID(),first:randomUUID(),current:randomUUID(),category:randomUUID(),location:randomUUID()};
  const state={problem_description:basic.description,category_ids:[ids.category],location_ref:'TEST-SIGNED-REFERENCE',budget_min_minor:null,budget_max_minor:null,currency:null,starts_at:null,ends_at:null,timezone:'Australia/Sydney',urgency:null,needs:[{...basic}],require_schedule_overlap:false,verified_only:false,
    source_refs:['problem_description','category_ids','needs'].map(field=>({field,message_id:ids.first,quote:firstText})),metadata:{schema_version:'ai-v3-task-v1',revision:1,locale:'en-AU',field_status:Object.fromEntries(taskFields.map(f=>[f,'unknown'])),pending_clarification:null,
      location:{ref:'TEST-SIGNED-REFERENCE',source:'database_location',source_id:ids.location,precision:'area_centre',latitude:40.98229,longitude:29.09032,country_code:'TR',city:'Istanbul',district:'Kadıköy'}}};
  Object.assign(state.metadata.field_status,{problem_description:'inferred',category_ids:'inferred',needs:'inferred',location_ref:'user_confirmed',timezone:'user_confirmed'});
  state.source_refs.push({field:'location_ref',message_id:ids.first,quote:"I'm in Kadıköy, Istanbul"});
  taskStateSchema.parse(state);
  const f={ids,state,history:[],events:[],messages:[]};
  f.messages=[{id:ids.first,conversation_id:ids.conversation,role:'user',body:firstText,sequence_no:'1',processing_status:'completed',structured_content:{context:null}},
    {id:ids.current,conversation_id:ids.conversation,role:'user',body:secondText,sequence_no:'3',processing_status:'processing',structured_content:{context:null}}];
  const scope={user_id:ids.owner,conversation_id:ids.conversation,turn_id:ids.current,task_revision:1};
  const calls=[];
  const client={async query(sql,p=[]){
    calls.push({sql,p});const s=sql.replace(/\s+/g,' ');
    if(!/^\s*SELECT/i.test(s))throw Error('In-memory fixture refuses SQL writes');
    if(s.includes('FROM users'))return {rows:p[0]===ids.owner?[{id:ids.owner,account_status:'active',roles:['customer']}]:[]};
    if(s.includes('FROM ai_conversations c JOIN ai_messages m'))return {rows:p[0]===ids.conversation&&p[1]===ids.owner&&p[2]===ids.current?[{...f.messages.find(m=>m.id===ids.current),task_snapshot:structuredClone(f.state),execution_metadata:{deadline_at:new Date(Date.now()+60000).toISOString()}}]:[]};
    if(s.includes('FROM ai_tool_events'))return {rows:f.events.filter(e=>e.conversation_id===p[0]&&e.turn_id===p[1])};
    if(s.includes('FROM ai_messages')){
      if(s.includes("role='assistant' OR"))return {rows:f.history.filter(m=>m.conversation_id===p[0]&&BigInt(m.sequence_no)<BigInt(p[1])&&(m.role==='assistant'||m.processing_status==='completed')).sort((a,b)=>Number(b.sequence_no)-Number(a.sequence_no)).slice(0,12)};
      const byIds=Array.isArray(p[1]),ceiling=byIds?p[2]:p[1],current=byIds?p[3]:p[2];
      let rows=f.messages.filter(m=>m.conversation_id===p[0]&&(!s.includes("role='user'")||m.role==='user')&&(!byIds||p[1].includes(m.id))&&(ceiling===undefined||BigInt(m.sequence_no)<=BigInt(ceiling)));
      // Emulate the actual SQL eligibility predicate; old missing predicates
      // deliberately return failed rows, exposing validator-only bypasses.
      if(s.includes('processing_status'))rows=rows.filter(m=>m.processing_status==='completed'||m.id===current&&(s.includes("processing_status='processing'")?m.processing_status==='processing':true));
      rows.sort((a,b)=>Number(b.sequence_no)-Number(a.sequence_no));
      if(s.includes('LIMIT 13'))rows=rows.slice(0,13);
      return {rows:structuredClone(rows)};
    }
    throw Error('Unexpected in-memory query: '+s);
  }};
  f.ctx={scope,state:f.state,turn:f.messages[1],client,catalog:{activeCategories:async()=>[{id:ids.category}]},ledger:{results:[]},locationService:{resolveReference:async ref=>{if(ref!=='TEST-SIGNED-REFERENCE')throw Error('Invalid test reference');return {...f.state.metadata.location,source_updated_at:null};}},checkDeadline:()=>{},fail:code=>{throw Error(code);}};
  f.client=client;f.calls=calls;
  f.proposal=()=>{const {location_ref,source_refs,metadata,...semantic}=structuredClone(f.state);return {...semantic,problem_description:'Actually, the kitchen faucet only leaks when I turn it off.',needs:[{...basic},{...leak}],location_selection:null};};
  f.bind=async proposal=>bindModelTask(modelToolArgumentSchemas.update_task_state.parse({task:proposal}).task,f.ctx);
  f.validate=async args=>updateTaskState(toolArgumentSchemas.update_task_state.parse(args),f.ctx);
  f.update=async proposal=>f.validate(await f.bind(proposal));
  f.history=[structuredClone(f.messages[0])];
  return f;
}
function publicResponse(cards,revision=1){return {status:cards.length?'recommendations':'no_match',clarification:null,recommendations:cards,message:cards.length?'Grounded provider options for your task. Reference prices require a quote.':'No eligible match was found under the current confirmed constraints.',next_action:cards.length?'contact_provider':'manual_search',task_revision:revision,coverage:{basis:'eligible_database_subset',search_complete:true},caveats:[],metadata:{prompt_version:null,schema_version:'ai-v3-phase4-decision-v1'}};}
function card(rank=1){return {provider_id:randomUUID(),service_id:randomUUID(),rank,business_name:'[TEST] Provider',experience_years:0,verification_status:'unverified',rating:{average:null,count:0,label:'No ratings yet'},service:{title:'[TEST] Repair',description:'[TEST] Provider-reported description',category:{id:randomUUID(),name:'Plumbing',slug:'plumbing'},reference_price:{minor:'900719925474099301',currency:'TRY',semantics:'reference'}},coverage:{city:'Istanbul',district:'Kadıköy',country_code:'TR',distance_km:0,radius_km:2,coverage:true,distance_basis:'service_area_centre',location_precision:'area_centre'},availability:null,rationales:[{need_id:'basic_service',relation:'possible_fit',text:'Provider-reported fit',evidence_ids:[randomUUID()]}],caveats:[],evidence_ids:[randomUUID()],observed_at:'2035-01-01T00:00:00Z',expires_at:'2035-01-01T00:05:00Z'};}
module.exports={fixture,card,publicResponse,firstText,secondText,symptom,basic,leak};
