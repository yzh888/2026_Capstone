'use strict';

const {fixture:ownedFixture}=require('./v3-pricing-fixture');
const {harness:serviceHarness,acquisition,now}=require('./slice-b-helpers');
const {clone,seal,uuid}=require('./helpers');
const {normalizeListingRow}=require('../../src/pricing/pricing.service');
const {queryIdentity,sourceVersion}=require('../../src/pricing/source-contract');
const {digest}=require('../../src/pricing/primitives');
const {requireRetrievalState}=require('../../src/ai-v3/services/eligibility.service');
const {createPricingEvidenceService}=require('../../src/ai-v3/services/pricing-evidence.service');
const {loadPricingEvidenceLedger}=require('../../src/ai-v3/orchestration/pricing-evidence-ledger');
const {TOOL_NAME,TOOL_VERSION}=require('../../src/ai-v3/schemas/pricing-evidence.schema');

async function fixture({production=false,policyState=null,rows=null,mutateContext=null}={}){
  const owned=ownedFixture(),h=serviceHarness({production,...(rows===null?{}:{rows})});
  owned.turn.execution_metadata.deadline_at='2026-10-20T01:00:00.000Z';
  h.input.context.geography=clone(owned.input.context.geography);
  if(policyState)h.input.policy=policyState;
  if(mutateContext)mutateContext(h.input.context);
  seal(h.input);
  const outcome=await h.run();
  const input=clone(h.input),context=input.context,policy=input.policy;
  const raw=policyState!==null||context.comparison===null||context.geography===null?null:await h.repository.readCohort();
  if(raw===null){
    input.batch={batch_version:'pricing-cohort-v1a',state:'not_requested',acquired_at:null,
      population:context.source_population,query_identity:null,candidates:[],has_more:false,known_geography_exclusions:null,snapshot_digest:null};
  }else{
    const candidates=[];
    for(const row of raw.rows.slice(0,256)){
      const metadata=production?null:await h.syntheticMetadataProvider.resolve({row,source_record_version:sourceVersion(row)});
      candidates.push(normalizeListingRow(row,context,policy,now,metadata));
    }
    input.batch={batch_version:'pricing-cohort-v1a',state:raw.rows.length===257?'truncated':'complete',acquired_at:now,
      population:context.source_population,query_identity:queryIdentity(context,policy),candidates,
      has_more:raw.rows.length===257,known_geography_exclusions:null,
      snapshot_digest:digest({version:'pricing-source-snapshot-v1',rows:raw.rows.map(sourceVersion),has_more:raw.rows.length===257})};
  }
  const scope={...owned.owner,task_revision:1},eventId=uuid(10001),records=new Map(),captures=new Map();
  const event={id:eventId,conversation_id:scope.conversation_id,turn_id:scope.turn_id,call_id:'d1_call',
    tool_name:TOOL_NAME,tool_version:TOOL_VERSION,task_revision:1,
    arguments:{task_revision:1,analysis_context_hash:context.context_hash},status:'processing',result:null};
  records.set(eventId,event);captures.set(eventId,{capture_version:'pricing-source-capture-v1',analysis_input:input,outcome,acquisition:raw});
  let time=now,idSequence=11000;
  const authorityProvider={resolve:jest.fn(async()=>{
    const turn=await owned.options.turnRepository.scope({...scope,call_id:'d1_authority'},owned.client,true);
    await requireRetrievalState(owned.state,{category_ids:owned.state.category_ids},
      {scope,turn,state:owned.state,client:owned.client,catalog:owned.catalog});
    return {owner_scope:{...scope,task_revision:owned.state.metadata.revision},state:clone(owned.state),context:clone(h.input.context),
      policy:clone(h.input.policy),deadline_at:'2026-10-20T01:00:00.000Z',client_capability:'pricing-analysis-v1a'};
  })};
  const eventRepository={get:jest.fn(async id=>clone(records.get(id))),listPricingIds:jest.fn(async()=>[...records.keys()])};
  const sourceCapture={load:jest.fn(async e=>clone(captures.get(e.id)))};
  const deps={mode:'offline_mock',clock:()=>time,authorityProvider,eventRepository,sourceCapture,ids:()=>uuid(idSequence++)};
  const service=createPricingEvidenceService(deps);
  const f={owned,h,scope,eventId,records,captures,authorityProvider,eventRepository,sourceCapture,deps,service,
    client:owned.client,setTime(value){time=value;},
    async complete(){const envelope=await service.create(eventId,scope,owned.client);event.status='completed';event.result=envelope;return envelope;},
    ledger(){return loadPricingEvidenceLedger({mode:'offline_mock',scope,client:owned.client,eventRepository,evidenceService:service,clock:deps.clock});}};
  return f;
}
module.exports={fixture};
