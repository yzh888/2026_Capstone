'use strict';
const {setup}=require('./d2-fixture');
const {row}=require('./slice-b-helpers');
const {uuid,clone,seal}=require('./helpers');
const {PUBLIC_LISTING_SQL}=require('../../src/pricing/pricing.repository');
const {createPricingGroundingService}=require('../../src/ai-v3/services/pricing-grounding.service');
const {createPricingEvidenceR2Service}=require('../../src/ai-v3/services/pricing-evidence.service');

describe('D2 fresh Pricing grounding with caller-owned mock transaction',()=>{
  test.each([false,true])('unchanged synthetic %s branch succeeds with fresh read and original times',async r2=>{
    const f=await setup({r2}),old=clone(f.envelope),out=await f.validate();
    expect(out.result).toEqual(old.data.result);expect(out.validated_at).toBe('2026-10-20T00:00:01.000Z');
    expect(out.fresh_source_read_at).toBe('2026-10-20T00:00:01.000Z');expect(out.fresh_computed_at).toBe(out.fresh_source_read_at);
    expect(out.result.freshness.source_read_at).toBe('2026-10-20T00:00:00.000Z');
    expect(f.syntheticRepository.readCohort).toHaveBeenCalledTimes(1);
    expect(f.syntheticRepository.readCohort.mock.calls[0][1]).toBe(f.client);expect(f.envelope).toEqual(old);
    expect(Object.isFrozen(out)).toBe(true);expect(Object.isFrozen(out.result)).toBe(true);
  });
  test('r2 production negative executes actual bounded Repository path on supplied client',async()=>{
    const f=await setup({r2:true,production:true}),out=await f.validate();
    expect(out.result.status).toBe('insufficient_data');expect(out.result.statistics).toBeNull();
    expect(out.result.reasons[0]).toBe('SOURCE_PROVENANCE_UNVERIFIED');
    const reads=f.sourceQueries();expect(reads).toHaveLength(1);expect(reads[0][0].text).toBe(PUBLIC_LISTING_SQL);
    expect(reads[0][0].values).toEqual([uuid(1),false,'41','29']);expect(reads[0][0].query_timeout).toBe(5000);
    expect(reads[0][0].signal).toBe(f.controller.signal);expect(f.syntheticRepository.readCohort).not.toHaveBeenCalled();
  });
  test.each(['changed_median','same_median_price','new_member','deleted_member','excluded_member'])('%s cannot reuse original aggregate',async attack=>{
    const rows=[row(),row(1),row(2)];if(attack==='excluded_member')rows[0].price_minor='-1';
    const f=await setup({rows});
    if(attack==='changed_median')f.fresh.rows[1].price_minor='250';
    if(attack==='same_median_price')f.fresh.rows[0].price_minor='101';
    if(attack==='new_member')f.fresh.rows.push({...row(3),price_minor:'200'});
    if(attack==='deleted_member')f.fresh.rows.pop();
    if(attack==='excluded_member')f.fresh.rows[0].price_minor='-2';
    await expect(f.validate()).rejects.toBeDefined();expect(f.syntheticRepository.readCohort).toHaveBeenCalledTimes(1);
  });
  test.each(['provider','category','category_id','coverage','radius','timestamp','visibility'])('changed %s dependency rejects even if median stays fixed',async attack=>{
    const f=await setup();const r=f.fresh.rows[0];
    if(attack==='provider')r.provider_operational=false;
    if(attack==='category')r.category_active=false;
    if(attack==='category_id')r.category_id=uuid(987);
    if(attack==='coverage')r.areas[0].covered=false;
    if(attack==='radius')r.areas[0].radius_km='11.00';
    if(attack==='timestamp')r.account_revision='2026-10-19T12:00:00.000001Z';
    if(attack==='visibility')r.areas[0].visibility='private';
    await expect(f.validate()).rejects.toBeDefined();
  });
  test.each(['scope','inclusions','verified_timestamp','verified_digest'])('changed normalized %s is committed',async attack=>{
    const f=await setup(),resolve=f.h.syntheticMetadataProvider.resolve.getMockImplementation();
    f.h.syntheticMetadataProvider.resolve.mockImplementation(async request=>{
      const m=await resolve(request);
      if(attack==='scope')m.scope.label='Different trusted scope';
      if(attack==='inclusions')m.scope.inclusions.materials='included';
      if(attack==='verified_timestamp')m.price_verified_at='2026-10-19T11:59:59.000Z';
      if(attack==='verified_digest')m.verified_value_digest='a'.repeat(64);
      return m;
    });await expect(f.validate()).rejects.toBeDefined();
  });
  test.each(['policy','context','revision','location','category','needs','capability','owner'])('fresh %s authority must remain valid',async attack=>{
    const f=await setup();
    if(attack==='policy')f.h.input.policy={state:'unapproved',policy_id:'revoked'};
    if(attack==='context'){f.h.input.context.comparison.scope.label='New scope';seal(f.h.input);}
    if(attack==='revision')f.owned.state.metadata.revision=2;
    if(attack==='location')f.owned.state.metadata.location_authority.revision=2;
    if(attack==='category')f.owned.catalog.activeCategories.mockResolvedValue([]);
    if(attack==='needs')f.owned.state.needs[0].description='Invented unsupported need';
    if(attack==='capability'){
      const original=f.authorityProvider.resolve.getMockImplementation();
      f.authorityProvider.resolve.mockImplementation(async(...args)=>({...await original(...args),client_capability:'forged'}));
    }
    if(attack==='owner')f.owned.active=false;
    await expect(f.validate()).rejects.toBeDefined();expect(f.syntheticRepository.readCohort).not.toHaveBeenCalled();
  });
  test('changed policy version with internally consistent digest still invalidates',async()=>{
    const f=await setup();f.h.input.policy.value.policy_version='fixture-policy-v2';seal(f.h.input);
    await expect(f.validate()).rejects.toBeDefined();
  });
  test.each(['equal','past'])('original expiry %s rejects before new acquisition',async kind=>{
    const f=await setup();f.setTime(kind==='equal'?f.envelope.expires_at:'2026-10-20T00:06:00.000Z');
    await expect(f.validate()).rejects.toBeDefined();expect(f.syntheticRepository.readCohort).not.toHaveBeenCalled();
  });
  test('freshness failure is not silently downgraded',async()=>{
    const f=await setup(),resolve=f.h.syntheticMetadataProvider.resolve.getMockImplementation();
    f.h.syntheticMetadataProvider.resolve.mockImplementation(async request=>({...await resolve(request),price_verified_at:null}));
    await expect(f.validate()).rejects.toBeDefined();
  });
  test('source population or attestation cannot be substituted',async()=>{
    const f=await setup();f.syntheticRepository.readCohort.mockResolvedValue({acquisition_version:'pricing-source-read-v1',
      source_kind:'marketplace_schema',rows:clone(f.fresh.rows)});await expect(f.validate()).rejects.toBeDefined();
    const g=await setup({r2:true});g.envelope.evidence[0].manifest.source_population_attestation='b'.repeat(64);
    await expect(g.validate()).rejects.toBeDefined();
  });
  test('original capture cannot replace the mandatory current read',async()=>{
    const f=await setup();f.fresh.error=Error('current source unavailable');
    await expect(f.validate()).rejects.toMatchObject({code:'PRICING_SOURCE_UNAVAILABLE'});
    expect(f.sourceCapture.load).toHaveBeenCalled();expect(f.syntheticRepository.readCohort).toHaveBeenCalledTimes(1);
  });
  test.each(['57014','QUERY_CANCELED','failure'])('current Repository %s failure is sanitized and never retried',async code=>{
    const f=await setup({r2:true,production:true});f.fresh.error=Object.assign(Error('private SQL secret'),{code});
    await expect(f.prepare()).rejects.toMatchObject({code:code==='failure'?'PRICING_SOURCE_UNAVAILABLE':'PRICING_TIMEOUT',
      message:'Pricing evidence could not be verified.'});expect(f.sourceQueries()).toHaveLength(1);
  });
  test('actual bounded dependency timeout rejects without a retry',async()=>{
    const f=await setup();f.runtime.deadline_at='2026-10-20T00:00:01.010Z';
    f.syntheticRepository.readCohort.mockImplementation(()=>new Promise(()=>{}));
    await expect(f.validate()).rejects.toMatchObject({code:'PRICING_TIMEOUT'});
    expect(f.syntheticRepository.readCohort).toHaveBeenCalledTimes(1);
  });
  test.each(['before','during'])('cancellation %s acquisition rejects',async when=>{
    const f=await setup();if(when==='before')f.controller.abort();else f.fresh.afterRead=()=>f.controller.abort();
    await expect(f.validate()).rejects.toMatchObject({code:'PRICING_TIMEOUT'});
    if(when==='before')expect(f.syntheticRepository.readCohort).not.toHaveBeenCalled();
  });
  test('authority changing during the source query is rechecked',async()=>{
    const f=await setup();f.fresh.afterRead=()=>{f.owned.state.metadata.revision=2;};await expect(f.validate()).rejects.toBeDefined();
  });
  test('expiry reached during current read never yields a late result',async()=>{
    const f=await setup();f.fresh.afterRead=()=>f.setTime(f.envelope.expires_at);await expect(f.validate()).rejects.toBeDefined();
  });
  test.each([{state:'missing'},{state:'unapproved',policy_id:'pending'}])('assessment-only %j reruns gates without source acquisition',async policyState=>{
    const f=await setup({r2:true,production:true,policyState}),out=await f.validate();
    expect(out.result.reasons).toEqual(['POLICY_NOT_APPROVED']);expect(f.sourceQueries()).toHaveLength(0);
    expect(f.syntheticRepository.readCohort).not.toHaveBeenCalled();
  });
  test('assessment cannot silently upgrade when a policy becomes approved',async()=>{
    const f=await setup({production:true,policyState:{state:'missing'}}),{fixture}=require('./slice-b-helpers');
    f.h.input.policy=fixture(true).policy;await expect(f.validate()).rejects.toBeDefined();expect(f.sourceQueries()).toHaveLength(0);
  });
  test('changed 257th sentinel invalidates unchanged retained prefix',async()=>{
    const f=await setup({r2:true,rows:Array.from({length:257},(_,i)=>row(i))});f.fresh.rows[256].price_minor='999';
    await expect(f.validate()).rejects.toBeDefined();
  });
  test('unchanged synthetic truncation stays a negative after fresh sentinel read',async()=>{
    const f=await setup({r2:true,rows:Array.from({length:257},(_,i)=>row(i))}),out=await f.validate();
    expect(out.result.reasons).toEqual(['COHORT_TRUNCATED']);expect(out.result.statistics).toBeNull();
  });
  test.each([0,257])('production %i acquired rows stay unsupported at original evidence conversion',async count=>{
    const {fixture}=require('./d1-fixture'),f=await fixture({production:true,rows:Array.from({length:count},(_,i)=>row(i))});
    await expect(createPricingEvidenceR2Service(f.deps).create(f.eventId,f.scope,f.client)).rejects.toMatchObject({code:'PRICING_MANIFEST_UNSUPPORTED'});
  });
  test('a recommendation fact ID or forged selector has no owned pricing event',async()=>{
    const f=await setup();await expect(f.validate({...f.decision,insight_ref:uuid(999)})).rejects.toBeDefined();
    await expect(f.validate(f.decision,{...f.scope,user_id:uuid(999)})).rejects.toBeDefined();
    await expect(f.validate(f.decision,f.scope,{query:jest.fn()})).rejects.toBeDefined();
  });
  test('default grounding does not invoke any dependency',async()=>{
    const f=await setup();await expect(createPricingGroundingService({...f.deps,mode:undefined}).validate(f.decision,f.scope,f.client,f.runtime))
      .rejects.toMatchObject({code:'PRICING_EVIDENCE_DISABLED'});
    expect(f.eventRepository.findInsightEvent).not.toHaveBeenCalled();
  });
});
