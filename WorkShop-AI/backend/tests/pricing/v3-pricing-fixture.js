'use strict';

// Explicit synthetic/offline harness; it does not configure the live runtime.
const {base,clone,seal,uuid}=require('./helpers');
const {createPricingService}=require('../../src/pricing/pricing.service');
const {harness:serviceHarness,now}=require('./slice-b-helpers');
const {initialTaskState}=require('../../src/ai-v3/orchestration/conversation-state');
const {createToolEventRepository}=require('../../src/ai-v3/repositories/tool-event.repository');
const {createLocationService}=require('../../src/ai-v3/services/location.service');
const {nativeTools}=require('../../src/ai-v3/llm/context-builder');
const {createPricingStagingDispatcher}=require('../../src/ai-v3/tools/pricing-staging-dispatcher');
const {bindingRef,CAPABILITY}=require('../../src/ai-v3/tools/pricing-stage.contract');

function fixture(){
  const owner={user_id:uuid(8001),conversation_id:uuid(8002),turn_id:uuid(8003)};
  const scope={...owner,task_revision:1,call_id:'pricing_call_1'};
  const runtime={deadline_at:'2026-10-20T00:00:05.000Z',signal:new AbortController().signal};
  const locationId=uuid(8004),clock=()=>now,body='I need synthetic repair. Selected service destination.';
  const locationService=createLocationService({secret:Buffer.alloc(32,7),now:()=>Date.parse(now)});
  const reference=locationService.issueLocation(locationId,owner);
  const state=initialTaskState();state.category_ids=[uuid(1)];state.location_ref=reference;
  state.needs=[{id:'basic_service',description:'synthetic repair',importance:'preference'}];
  state.source_refs=['category_ids','location_ref','needs'].map(field=>({field,message_id:owner.turn_id,quote:body}));
  Object.assign(state.metadata.field_status,{category_ids:'inferred',location_ref:'user_confirmed',needs:'inferred'});
  Object.assign(state.metadata,{revision:1,location:{ref:reference,source:'database_location',source_id:locationId,
    precision:'area_centre',latitude:41,longitude:29,country_code:'TR',city:'Synthetic city',district:'Synthetic district'},
    location_authority:{status:'active',revision:1,source_message_id:owner.turn_id,source_sequence_no:2,
      quotes:[body],kind:'structured',target_location_id:locationId,active_ref:reference,clarification_message_id:null}});
  const input=base();input.context.geography.location_ref=reference;seal(input);
  const f={owner,scope,runtime,state,input,clock,locationService,queries:[],events:[],active:true,accountStatus:'active',roles:['customer']};
  f.turn={id:owner.turn_id,conversation_id:owner.conversation_id,role:'user',processing_status:'processing',body,
    sequence_no:'2',structured_content:{context:{location:{location_id:locationId}}},
    execution_metadata:{deadline_at:runtime.deadline_at,tool_calls:0}};
  f.client={query:jest.fn(async(sql,values=[])=>{
    f.queries.push({sql,values});
    if(typeof sql!=='string'||!/^\s*SELECT\b/i.test(sql))throw new Error('Read-only mock client refused SQL.');
    if(sql.includes('FROM users'))return {rows:values[0]===owner.user_id?[{id:owner.user_id,account_status:f.accountStatus,roles:f.roles}]:[]};
    if(sql.includes('FROM ai_conversations c JOIN ai_messages m'))return {rows:f.active&&values[0]===owner.conversation_id
      && values[1]===owner.user_id && values[2]===owner.turn_id?[{...clone(f.turn),task_snapshot:clone(f.state)}]:[]};
    if(sql.includes('FROM ai_messages')){
      if(values[0]!==owner.conversation_id)return {rows:[]};
      const ids=Array.isArray(values[2])?values[2]:[values[1]];
      return {rows:ids.includes(owner.turn_id)&&f.sourceOwned!==false?[clone(f.turn)]:[]};
    }
    if(sql.includes('FROM ai_tool_events'))return {rows:clone(f.events)};
    throw new Error('Unexpected read in offline fixture.');
  })};
  f.catalog={activeCategories:jest.fn(async ids=>ids.map(id=>({id}))),
    location:jest.fn(async id=>id===locationId?{id:locationId,latitude:'41.000000',longitude:'29.000000',
      country_code:'TR',city:'Synthetic city',district:'Synthetic district',updated_at:new Date('2026-10-19T12:00:00.000Z')}:null)};
  f.admission={...owner,environment:'offline_mock',accepted_capability:CAPABILITY,offline_rollout_enabled:true};
  f.admissionProvider={resolve:jest.fn(async()=>clone(f.admission))};
  // The binding provider and the Slice B contextProvider share a private map.
  // A hash is only a lookup/consistency key; stage ownership checks grant authority.
  const contexts=new Map();
  f.contextBinding={resolveAndBind:jest.fn(async({scope,state})=>{
    const context=clone(f.input.context),binding_ref=bindingRef({scope,state,context});
    contexts.set(binding_ref,context);return {context,binding_ref};
  })};
  f.serviceHarness=serviceHarness();f.serviceHarness.input=f.input;
  f.serviceHarness.dependencies.contextProvider={resolve:jest.fn(async({binding_ref})=>{
    if(!contexts.has(binding_ref))throw Error('Unregistered server binding.');return clone(contexts.get(binding_ref));
  })};
  const realService=createPricingService(f.serviceHarness.dependencies);
  f.pricingService={analyze:jest.fn((...args)=>realService.analyze(...args))};
  f.options={mode:'offline_mock',offlineRolloutEnabled:true,legacyTools:nativeTools,ownerScope:owner,clock,
    turnRepository:createToolEventRepository(),admissionProvider:f.admissionProvider,
    contextBinding:f.contextBinding,pricingService:f.pricingService,catalog:f.catalog,locationService};
  f.make=overrides=>createPricingStagingDispatcher({...f.options,...overrides});
  f.stage=f.make();
  f.run=(args={},scope=f.scope)=>f.stage.dispatchModel('get_market_price_insights',args,scope,f.client,f.runtime);
  return f;
}
module.exports={fixture,now};
