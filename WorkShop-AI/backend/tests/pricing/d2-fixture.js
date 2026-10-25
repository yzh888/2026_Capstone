'use strict';
const {fixture}=require('./d1-fixture');
const {clone}=require('./helpers');
const {PUBLIC_LISTING_SQL}=require('../../src/pricing/pricing.repository');
const {createPricingEvidenceR2Service}=require('../../src/ai-v3/services/pricing-evidence.service');
const {createPricingGroundingService}=require('../../src/ai-v3/services/pricing-grounding.service');
const {createPricingFinalization}=require('../../src/ai-v3/services/pricing-finalization.service');
async function setup({r2=false,...options}={}){
  const f=await fixture(options),reader=r2?createPricingEvidenceR2Service(f.deps):f.service;
  const envelope=await reader.create(f.eventId,f.scope,f.client);
  Object.assign(f.records.get(f.eventId),{status:'completed',result:envelope});
  const fresh={rows:clone(f.captures.get(f.eventId).acquisition?.rows??[]),error:null,afterRead:null};
  const oldQuery=f.client.query.getMockImplementation();
  f.client.query.mockImplementation(async(sql,values)=>{
    if(sql?.text===PUBLIC_LISTING_SQL){
      if(fresh.error)throw fresh.error;if(fresh.afterRead)fresh.afterRead();return {rows:clone(fresh.rows)};
    }
    return oldQuery(sql,values);
  });
  f.eventRepository.findInsightEvent=jest.fn(async(scope,selector,client)=>{
    if(client!==f.client)throw Error('Foreign client');
    return [...f.records.values()].find(e=>e.result?.data.insight_ref===selector)?.id??null;
  });
  // Independent CURRENT fixture read, not an original sourceCapture replay.
  // Only production mocks execute the real Pricing Repository SQL adapter.
  const syntheticRepository={sourceKind:'offline_synthetic_fixture',readCohort:jest.fn(async(request,client,runtime)=>{
    if(client!==f.client)throw Error('Foreign client');
    if(fresh.error)throw fresh.error;if(fresh.afterRead)fresh.afterRead();
    return {acquisition_version:'pricing-source-read-v1',source_kind:'offline_synthetic_fixture',rows:clone(fresh.rows)};
  })};
  const deps={...f.deps,turnRepository:f.owned.options.turnRepository,catalog:f.owned.catalog,
    syntheticRepository,syntheticMetadataProvider:f.h.syntheticMetadataProvider};
  const grounding=createPricingGroundingService(deps),finalization=createPricingFinalization(deps);
  const decision={schema_version:'ai-v3-pricing-decision-v1a',status:'pricing_analysis',insight_ref:envelope.data.insight_ref};
  const controller=new AbortController(),runtime={deadline_at:'2026-10-20T01:00:00.000Z',signal:controller.signal};
  f.setTime('2026-10-20T00:00:01.000Z');
  return {...f,envelope,fresh,deps,syntheticRepository,grounding,finalization,decision,runtime,controller,
    validate(input=decision,scope=f.scope,client=f.client){return grounding.validate(input,scope,client,runtime);},
    prepare(input=decision){return finalization.prepare(input,f.scope,f.client,runtime);},
    sourceQueries(){return f.client.query.mock.calls.filter(([sql])=>sql?.text===PUBLIC_LISTING_SQL);},
  };
}
module.exports={setup};
