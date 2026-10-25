'use strict';
const {harness,row}=require('./slice-b-helpers');
const {setup}=require('./d3a-fixture');
const {createPricingCapturedService}=require('../../src/ai-v3/services/pricing-source-capture.service');
const {createPricingEvidenceR2Service}=require('../../src/ai-v3/services/pricing-evidence.service');
describe('D3-A exact original capture from the real B dependency calls',()=>{
  test.each([false,true])('original production=%s acquisition is captured without another source read',async production=>{
    const h=harness({production}),service=createPricingCapturedService({mode:'offline_mock',...h.dependencies});
    const out=await service.analyze({binding_ref:h.input.context.context_hash},h.client,h.runtime);
    expect(out.kind).toBe('captured_analysis');expect(h.repository.readCohort).toHaveBeenCalledTimes(1);
    expect(out.capture.analysis_input.context).toEqual(h.input.context);expect(out.capture.analysis_input.policy).toEqual(h.input.policy);
    expect(out.capture.acquisition.rows).toHaveLength(3);expect(out.capture.outcome.result.statistics===null).toBe(production);
  });
  test.each([{state:'missing'},{state:'unapproved',policy_id:'pending'}])('original %j policy negative records no acquired source',async policy=>{
    const h=harness({production:true});h.input.policy=policy;
    const out=await createPricingCapturedService({mode:'offline_mock',...h.dependencies}).analyze({binding_ref:h.input.context.context_hash},h.client,h.runtime);
    expect(out.kind).toBe('captured_analysis');expect(out.capture.acquisition).toBeNull();
    expect(out.capture.analysis_input.batch.state).toBe('not_requested');expect(h.repository.readCohort).not.toHaveBeenCalled();
  });
  test('capture overflow remains infrastructure/resource unavailable and never partial evidence',async()=>{
    const h=harness({rows:Array.from({length:256},(_,i)=>row(i))});
    const out=await createPricingCapturedService({mode:'offline_mock',...h.dependencies}).analyze({binding_ref:h.input.context.context_hash},h.client,h.runtime);
    expect(out.kind).toBe('unavailable');expect(out.result.code).toBe('PRICING_RESOURCE_LIMIT');expect(out).not.toHaveProperty('capture');
  });
  test('source error is not turned into an empty cohort; default capture construction stays disabled',async()=>{
    const h=harness();h.repository.readCohort.mockRejectedValue(Error('source unavailable'));
    const service=createPricingCapturedService({mode:'offline_mock',...h.dependencies});
    const out=await service.analyze({binding_ref:h.input.context.context_hash},h.client,h.runtime);
    expect(out.kind).toBe('unavailable');expect(out.result.code).toBe('PRICING_SOURCE_UNAVAILABLE');
    await expect(createPricingCapturedService(h.dependencies).analyze({},h.client,h.runtime)).rejects.toMatchObject({code:'PRICING_EVIDENCE_DISABLED'});
  });
  test('actual observed B capture can persist and recover after clearing all original fixture maps',async()=>{
    const f=await setup(),r=await f.reserve();
    const out=await createPricingCapturedService({mode:'offline_mock',...f.h.dependencies}).analyze(
      {binding_ref:f.h.input.context.context_hash},f.client(),f.runtime);
    expect(out.kind).toBe('captured_analysis');
    const event=await f.transaction(c=>f.bound.completeSuccess(r.event.id,out.capture,c));f.captures.clear();f.records.clear();
    const next=f.restart().bound,service=createPricingEvidenceR2Service({...f.deps,eventRepository:next.eventRepository,sourceCapture:next.sourceCapture});
    expect((await service.verifyEvent(event.id,f.scope,f.client())).kind).toBe('current');
  });
});
