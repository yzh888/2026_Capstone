'use strict';
const {fixture}=require('./d1-fixture');
const {clone,uuid}=require('./helpers');
const {SQL,createPricingEventRepository}=require('../../src/ai-v3/repositories/pricing-event.repository');
const {PUBLIC_LISTING_SQL}=require('../../src/pricing/pricing.repository');
const {createPricingDurableAdmission}=require('../../src/ai-v3/services/pricing-durable-admission.service');
const {requireRetrievalState}=require('../../src/ai-v3/services/eligibility.service');
async function setup(options={}){
  const f=await fixture(options),capture=clone(f.captures.get(f.eventId)),backendQuery=f.client.query.getMockImplementation();
  const shared={rows:[],toolCalls:0,commits:0,failReserve:false,failCommit:false,afterCommit:null,overrides:new Map(),
    sourceRows:clone(capture.acquisition?.rows??[]),queries:[]};
  let sequence=40000,queue=Promise.resolve();
  function client(){return {query:jest.fn(async(sql,values)=>{
    const text=typeof sql==='string'?sql:sql.text,p=typeof sql==='string'?values:sql.values;
    shared.queries.push({text,values:p});
    if(shared.overrides.has(text))return shared.overrides.get(text)(p);
    f.owned.turn.execution_metadata.tool_calls=shared.toolCalls;
    if(text===PUBLIC_LISTING_SQL)return {rows:clone(shared.sourceRows)};
    if(text===SQL.reserve){
      if(shared.toolCalls>=20)return {rows:[]};shared.toolCalls++;
      if(shared.failReserve)throw Error('atomic counted/insert failure');
      if(shared.rows.some(r=>r.turn_id===p[2]&&r.call_id===p[4]))throw Error('unique turn/call conflict');
      const row={id:uuid(sequence++),conversation_id:p[1],turn_id:p[2],call_id:p[4],tool_name:'get_market_price_insights',
        tool_version:p[5],task_revision:p[3],arguments:clone(p[6]),status:'processing',result:null,error_code:null};
      shared.rows.push(row);return {rows:[clone(row)]};
    }
    if(text===SQL.finish){
      const row=shared.rows.find(r=>r.conversation_id===p[1]&&r.turn_id===p[2]&&r.id===p[3]&&r.status==='processing');
      if(!row)return {rows:[]};Object.assign(row,{status:p[4],result:clone(p[5]),error_code:p[6]});return {rows:[clone(row)]};
    }
    if(Object.values(SQL).includes(text)){
      let rows=shared.rows.filter(r=>p[0]===f.scope.user_id&&r.conversation_id===p[1]&&r.turn_id===p[2]);
      if(text===SQL.get)rows=rows.filter(r=>r.id===p[3]);
      if(text===SQL.call)rows=rows.filter(r=>r.call_id===p[3]);
      if(text===SQL.attempt)rows=rows.filter(r=>r.tool_name==='get_market_price_insights'&&r.task_revision===p[3]&&r.arguments.analysis_context_hash===p[4]);
      if(text===SQL.insight)rows=rows.filter(r=>r.tool_name==='get_market_price_insights'&&r.task_revision===p[3]&&r.status==='completed'&&r.result?.envelope?.data.insight_ref===p[4]);
      if(text===SQL.ids)return {rows:rows.filter(r=>r.tool_name==='get_market_price_insights'&&r.task_revision===p[3]).slice(0,21).map(r=>({id:r.id}))};
      return {rows:clone(rows.slice(0,2))};
    }
    if(text.startsWith("UPDATE ai_tool_events SET status='interrupted'")){
      let rowCount=0;for(const r of shared.rows)if(r.status==='processing'&&(!p?.[0]||r.conversation_id===p[0])){
        Object.assign(r,{status:'interrupted',error_code:'AI_V3_INTERRUPTED'});rowCount++;
      }return {rowCount};
    }
    return backendQuery(text,p);
  })};}
  const authorityProvider={resolve:jest.fn(async(scope,c)=>{
    const turn=await f.owned.options.turnRepository.scope(scope,c,true);
    await requireRetrievalState(f.owned.state,{category_ids:f.owned.state.category_ids},
      {scope,turn,state:f.owned.state,client:c,catalog:f.owned.catalog});
    return {owner_scope:{...scope,task_revision:f.owned.state.metadata.revision},state:clone(f.owned.state),context:clone(f.h.input.context),
      policy:clone(f.h.input.policy),deadline_at:f.owned.turn.execution_metadata.deadline_at,client_capability:'pricing-analysis-v1a'};
  })};
  const runtime={deadline_at:'2026-10-20T01:00:00.000Z',signal:new AbortController().signal};
  const deps={mode:'offline_mock',clock:f.deps.clock,turnRepository:f.owned.options.turnRepository,catalog:f.owned.catalog,authorityProvider};
  const transaction=jest.fn(async work=>{
    const previous=queue;let release;queue=new Promise(resolve=>{release=resolve;});await previous;
    const snapshot=JSON.stringify({rows:shared.rows,toolCalls:shared.toolCalls});
    try{
      const out=await work(client());if(shared.failCommit)throw Error('commit failure');
      // JSON roundtrip models stored data, with no original object references.
      shared.rows=JSON.parse(JSON.stringify(shared.rows));shared.commits++;
      if(shared.afterCommit)shared.afterCommit();return out;
    }catch(error){Object.assign(shared,JSON.parse(snapshot));throw error;}finally{release();}
  });
  function restart(overrides={}){
    const repository=createPricingEventRepository({...deps,...overrides});
    return {repository,bound:repository.bind(f.scope,runtime),
      admission:createPricingDurableAdmission({mode:'offline_mock',transaction,repository,clock:deps.clock})};
  }
  const current=restart();
  async function reserve(callId='durable_call'){return current.admission.admit(f.scope,callId,runtime);}
  async function complete(eventId){return transaction(c=>restart().bound.completeSuccess(eventId,capture,c));}
  return {...f,shared,capture,deps,runtime,authorityProvider,transaction,client,restart,reserve,complete,...current};
}
module.exports={setup};
