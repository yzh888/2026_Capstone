'use strict';

const {fixture}=require('./d1-fixture');
const {row}=require('./slice-b-helpers');
const {clone,uuid,seal,at}=require('./helpers');
const {digest}=require('../../src/pricing/primitives');
const {sourceVersion}=require('../../src/pricing/source-contract');
const {createPricingEvidenceService,convertVerifiedReceipt}=require('../../src/ai-v3/services/pricing-evidence.service');
const {manifestSchema,envelopeSchema,analyticalDigest,membershipDigest}=require('../../src/ai-v3/schemas/pricing-evidence.schema');
describe('D1: strict receipt conversion and independently bound aggregate evidence',()=>{
  test('real Slice B synthetic outcome becomes an offline versioned aggregate',async()=>{
    const f=await fixture(),envelope=await f.complete(),e=envelope.evidence[0];
    expect(envelopeSchema.safeParse(envelope).success).toBe(true);expect(envelope.data.result.statistics.median.rounded_minor).toBe('200');
    expect(e.manifest.manifest_version).toBe('pricing-provenance-manifest-v1a');
    expect(e.evidence_version).toBe('pricing-aggregate-evidence-v1a');expect(e.manifest.leaves).toHaveLength(3);
    expect(e.source_snapshot_digest).toBe(f.captures.get(f.eventId).outcome.private_manifest.source_snapshot_digest);
    expect(e.manifest.context_snapshot.source_population).toBe('synthetic_fixture');
    expect(envelope.data.result.limitations).toContain('SYNTHETIC_DEMONSTRATION_ONLY');
    expect((await f.service.verifyEvent(f.eventId,f.scope,f.client)).kind).toBe('current');
  });
  test.each([{state:'missing'},{state:'unapproved',policy_id:'awaiting-review'}])('owned production %j assessment remains non-numerical',async policyState=>{
    const f=await fixture({production:true,policyState}),v=await f.complete(),e=v.evidence[0];
    expect(e.manifest.kind).toBe('assessment_only');expect(e.manifest.leaves).toEqual([]);
    expect(e.source_snapshot_digest).toBeNull();expect(e.manifest.source_population_attestation).toBeNull();
    expect(v.data.result.statistics).toBeNull();expect(v.data.result.reasons).toContain('POLICY_NOT_APPROVED');
    expect(v.data.result.accounting.sample_count).toBeNull();
  });
  test.each([
    c=>{c.comparison=null;},c=>{c.geography=null;},
  ])('assessment-only unresolved context retains server location epoch (%#)',async mutateContext=>{
    const f=await fixture({mutateContext}),v=await f.complete();
    expect(v.evidence[0].manifest.kind).toBe('assessment_only');expect(v.evidence[0].location_authority_revision).toBe(1);
    expect(v.data.result.evaluation_stage).toBe('context');
  });
  test('production acquired receipt with unknown genuine provenance is explicitly unsupported',async()=>{
    const f=await fixture({production:true});
    expect(f.captures.get(f.eventId).outcome.result.statistics).toBeNull();
    await expect(f.service.create(f.eventId,f.scope,f.client)).rejects.toMatchObject({code:'PRICING_MANIFEST_UNSUPPORTED'});
    expect(f.records.get(f.eventId).result).toBeNull();
  });
  test('a null production attestation cannot pass the unchanged complete manifest contract',async()=>{
    const f=await fixture({production:true}),r=f.captures.get(f.eventId).outcome.private_manifest;
    const {receipt_version,source_snapshot_digest,...shared}=r;
    expect(manifestSchema.safeParse({manifest_version:'pricing-provenance-manifest-v1a',...shared}).success).toBe(false);
  });
  test('unsupported receipt version or arbitrary synthetic attestation is rejected',async()=>{
    const f=await fixture(),r=f.captures.get(f.eventId).outcome.private_manifest;
    expect(()=>convertVerifiedReceipt({...r,receipt_version:'pricing-acquisition-receipt-v2'})).toThrow();
    const forged={...r,source_population_attestation:digest('not-authentication')};forged.membership_digest=membershipDigest(forged);
    expect(()=>convertVerifiedReceipt(forged)).toThrow(expect.objectContaining({code:'PRICING_ATTESTATION_UNSUPPORTED'}));
  });
  test('analytical digest omits exactly the three normative time fields',async()=>{
    const f=await fixture(),v=await f.complete(),r=clone(v.data.result),hash=analyticalDigest(r);
    r.computed_at='2026-10-20T00:00:01.000Z';r.expires_at='2026-10-20T00:04:59.000Z';r.freshness.source_read_at=r.computed_at;
    expect(analyticalDigest(r)).toBe(hash);r.freshness.oldest_price_verified_at='2026-10-19T11:00:00.000Z';
    expect(analyticalDigest(r)).not.toBe(hash);
  });
  test.each([
    v=>{v.data.result.statistics.median.rounded_minor='201';},
    v=>{v.data.result.statistics.reference_interval.lower.rounded_minor='149';},
    v=>{v.evidence[0].result_digest=digest('tampered');},
    v=>{v.evidence[0].analytical_digest=digest('tampered');},
    v=>{v.evidence[0].manifest_digest=digest('tampered');},
    v=>{v.data.result.reasons=['NO_COMPARABLE_SAMPLES'];},
    v=>{v.tool_version='ai-v3-tools-v1';},
    v=>{v.evidence[0].evidence_version='pricing-aggregate-evidence-v2';},
    v=>{v.evidence[0].algorithm_version='listing-average-v1';},
    v=>{v.evidence[0].policy_version='wrong-policy';},
    v=>{v.data.result.data_source.population='marketplace_public_listings';},
    v=>{v.data.result.customer_quote_id=uuid(99);},
  ])('tampered monetary/result/version fields fail (%#)',async mutate=>{
    const f=await fixture(),v=await f.complete();mutate(v);
    await expect(f.service.verifyEvent(f.eventId,f.scope,f.client)).rejects.toBeDefined();
  });
  test('coherently rehashed synthetic price forgery still fails the trusted original capture',async()=>{
    const f=await fixture(),v=await f.complete();
    v.data.result.statistics.median={exact_minor:{numerator:'201',denominator:'1'},rounded_minor:'201'};
    v.evidence[0].result_digest=digest(v.data.result);v.evidence[0].analytical_digest=analyticalDigest(v.data.result);
    expect(envelopeSchema.safeParse(v).success).toBe(true);
    await expect(f.service.verifyEvent(f.eventId,f.scope,f.client)).rejects.toMatchObject({code:'PRICING_EVIDENCE_MISMATCH'});
  });
  test.each([[],['data'],['evidence','0'],['evidence','0','manifest'],['evidence','0','owner_scope'],
    ['evidence','0','manifest','leaves','0']].map(path=>[path]))('unknown aggregate field at %j is never stripped',async target=>{
    const f=await fixture(),v=await f.complete();at(v,target).customer_private='forbidden';
    expect(envelopeSchema.safeParse(v).success).toBe(false);
  });
  test('a different receipt-binding interpretation is unsupported',async()=>{
    const f=await fixture(),v=await f.complete();v.evidence[0].source_binding_version='unversioned-reinterpretation';
    await expect(f.service.verifyEvent(f.eventId,f.scope,f.client)).rejects.toBeDefined();
  });
  test('source capture is required; self-consistent hashes alone cannot load evidence',async()=>{
    const f=await fixture();await f.complete();f.captures.delete(f.eventId);
    await expect(f.service.verifyEvent(f.eventId,f.scope,f.client)).rejects.toBeDefined();
  });
  test('canonical content survives object-key order changes but preserves original times',async()=>{
    const f=await fixture(),v=await f.complete(),e=v.evidence[0];
    expect(digest(Object.fromEntries(Object.entries(v.data.result).reverse()))).toBe(e.result_digest);
    expect(e.observed_at).toBe(v.data.result.computed_at);expect(e.expires_at).toBe(v.data.result.expires_at);
    expect(e.manifest.source_acquired_at).toBe(v.data.result.freshness.source_read_at);
  });
  test('original analysis expiry is dynamically bounded by price freshness',async()=>{
    const f=await fixture(),capture=f.captures.get(f.eventId);
    // Rebuild a genuine captured service outcome with an attestation one second
    // inside its test-only age boundary; do not mutate an existing expiry hash.
    const resolve=f.h.syntheticMetadataProvider.resolve.getMockImplementation();
    f.h.syntheticMetadataProvider.resolve.mockImplementation(async request=>({...await resolve(request),price_verified_at:'2026-10-19T00:00:01.000Z'}));
    const outcome=await f.h.run();capture.outcome=outcome;
    capture.analysis_input.batch.candidates.forEach(c=>{c.observation.provenance.price_verified_at='2026-10-19T00:00:01.000Z';});
    const {sourceLeaf}=require('../../src/ai-v3/services/pricing-evidence.service');
    const r=capture.outcome.private_manifest;expect(r.leaves).toEqual(capture.analysis_input.batch.candidates.map(sourceLeaf));
    expect(r.membership_digest).toBe(membershipDigest(r));
    const v=await f.complete();expect(v.expires_at).toBe('2026-10-20T00:00:01.000Z');f.setTime(v.expires_at);
    expect((await f.service.verifyEvent(f.eventId,f.scope,f.client)).kind).toBe('historical');
  });
  test.each(['missing','extra','changed','reordered'])('receipt %s leaf is rejected even with a new membership hash',async kind=>{
    const f=await fixture(),r=f.captures.get(f.eventId).outcome.private_manifest;
    if(kind==='missing')r.leaves.pop();if(kind==='extra')r.leaves.push({service_id:uuid(9999),source_leaf_digest:digest('extra')});
    if(kind==='changed')r.leaves[0].source_leaf_digest=digest('changed');if(kind==='reordered')r.leaves.reverse();
    r.membership_digest=membershipDigest(r);
    await expect(f.service.create(f.eventId,f.scope,f.client)).rejects.toBeDefined();
  });
  test('excluded invalid listing remains one committed leaf',async()=>{
    const rows=[row(),row(1),row(2)];rows[0].price_minor='-1';const f=await fixture({rows}),v=await f.complete();
    expect(v.evidence[0].manifest.leaves).toHaveLength(3);expect(v.data.result.accounting.excluded_count).toBe(1);
    expect(v.data.result.statistics).toBeNull();
  });
  test('complete-empty retains exact evaluated zero and complete synthetic provenance',async()=>{
    const f=await fixture({rows:[]}),v=await f.complete();expect(v.evidence[0].manifest.kind).toBe('complete_cohort');
    expect(v.evidence[0].manifest.leaves).toEqual([]);expect(v.data.result.accounting.sample_count).toBe(0);
  });
  test('257th service preserves truncation and its separate sentinel snapshot commitment',async()=>{
    const f=await fixture({rows:Array.from({length:257},(_,i)=>row(i))}),v=await f.complete(),m=v.evidence[0].manifest;
    expect(m.kind).toBe('truncated_prefix');expect(m.has_more).toBe(true);expect(m.leaves).toHaveLength(256);
    expect(v.data.result.statistics).toBeNull();expect(v.data.result.accounting.sample_count).toBeNull();
    const c=f.captures.get(f.eventId);c.acquisition.rows[256].price_minor='999';
    c.analysis_input.batch.snapshot_digest=digest({version:'pricing-source-snapshot-v1',rows:c.acquisition.rows.map(sourceVersion),has_more:true});
    c.outcome.private_manifest.source_snapshot_digest=c.analysis_input.batch.snapshot_digest;
    await expect(f.service.verifyEvent(f.eventId,f.scope,f.client)).rejects.toMatchObject({code:'PRICING_EVIDENCE_MISMATCH'});
  });
  test('future source revision is not accepted even when the source outcome was negative',async()=>{
    const f=await fixture(),c=f.captures.get(f.eventId);c.acquisition.rows[0].account_revision='2026-10-20T00:00:00.000001Z';
    c.analysis_input.batch.snapshot_digest=digest({version:'pricing-source-snapshot-v1',rows:c.acquisition.rows.map(sourceVersion),has_more:false});
    await expect(f.service.create(f.eventId,f.scope,f.client)).rejects.toMatchObject({code:'PRICING_SOURCE_FUTURE'});
  });
  test('infrastructure and staging-only outcomes cannot mint analytical evidence',async()=>{
    const f=await fixture(),c=f.captures.get(f.eventId);
    c.outcome={kind:'unavailable',result:{schema_version:'pricing-service-unavailable-v1a',status:'unavailable',
      code:'PRICING_SOURCE_UNAVAILABLE',retryable_in_turn:false,computed_at:c.analysis_input.as_of,statistics:null,accounting:null,evidence_ref:null}};
    await expect(f.service.create(f.eventId,f.scope,f.client)).rejects.toMatchObject({code:'PRICING_ANALYSIS_REQUIRED'});
    c.outcome=await f.owned.run();await expect(f.service.create(f.eventId,f.scope,f.client)).rejects.toBeDefined();
  });
  test('factory defaults never create production evidence or call dependencies',async()=>{
    const f=await fixture(),closed=createPricingEvidenceService({...f.deps,mode:undefined});
    await expect(closed.create(f.eventId,f.scope,f.client)).rejects.toMatchObject({code:'PRICING_EVIDENCE_DISABLED'});
    expect(f.authorityProvider.resolve).not.toHaveBeenCalled();
  });
});
