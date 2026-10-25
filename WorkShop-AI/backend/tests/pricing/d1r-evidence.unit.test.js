'use strict';

const fs=require('node:fs');
const path=require('node:path');
const {fixture}=require('./d1-fixture');
const {fixture:ownedFixture}=require('./v3-pricing-fixture');
const {clone,uuid}=require('./helpers');
const {row}=require('./slice-b-helpers');
const {digest}=require('../../src/pricing/primitives');
const {analyzeComparablePrices}=require('../../src/pricing/analysis');
const {receiptSchema}=require('../../src/pricing/source-contract');
const {createPricingEvidenceService,createPricingEvidenceR2Service}=require('../../src/ai-v3/services/pricing-evidence.service');
const old=require('../../src/ai-v3/schemas/pricing-evidence.schema');
const r2=require('../../src/ai-v3/schemas/pricing-evidence-r2.schema');
const {loadPricingEvidenceLedger}=require('../../src/ai-v3/orchestration/pricing-evidence-ledger');
const {registry}=require('../../src/ai-v3/tools/registry');
const {evidenceSchema}=require('../../src/ai-v3/schemas/evidence.schema');
const {validateToolResult}=require('../../src/ai-v3/schemas/tool-results.schemas');
const {publicResponseSchema}=require('../../src/ai-v3/schemas/public-response.schema');
const {decisionSchema}=require('../../src/ai-v3/schemas/decision.schema');

async function setup(options={production:true}){
  const f=await fixture(options),service=createPricingEvidenceR2Service(f.deps);
  return {...f,r2Service:service,
    async completeR2(){
      const v=await service.create(f.eventId,f.scope,f.client);
      Object.assign(f.records.get(f.eventId),{status:'completed',result:v});return v;
    },
    r2Ledger(){return loadPricingEvidenceLedger({mode:'offline_mock',scope:f.scope,client:f.client,
      eventRepository:f.eventRepository,evidenceService:service,clock:f.deps.clock});},
  };
}
function receiptOf(m){const {manifest_version,population_provenance_state,receipt_digest,...receipt}=m;return receipt;}
function rehash(v){
  const e=v.evidence[0],m=e.manifest;
  if(m.kind!=='assessment_only')m.membership_digest=old.membershipDigest(m);
  m.receipt_digest=digest(receiptOf(m));e.manifest_digest=digest(m);
  e.result_digest=digest(v.data.result);e.analytical_digest=old.analyticalDigest(v.data.result);
}

describe('D1-R: exact versioned unverified-production negative contract',()=>{
  test('original v1a synthetic envelope is unchanged and verified by both readers',async()=>{
    const f=await setup({production:false}),v=await f.complete();
    expect(old.envelopeSchema.safeParse(v).success).toBe(true);expect(r2.envelopeR2Schema.safeParse(v).success).toBe(false);
    expect((await f.r2Service.verifyEvent(f.eventId,f.scope,f.client)).kind).toBe('current');
    expect(await (await f.r2Ledger()).resolve(v.data.insight_ref)).toMatchObject({result:{status:'ok',data_source:{population:'synthetic_fixture'}}});
    expect(v.evidence[0].manifest).not.toHaveProperty('population_provenance_state');
  });
  test('old v1a null-attestation production complete remains rejected',async()=>{
    const f=await setup(),receipt=f.captures.get(f.eventId).outcome.private_manifest;
    const {receipt_version,source_snapshot_digest,...shared}=receipt;
    expect(old.manifestSchema.safeParse({manifest_version:'pricing-provenance-manifest-v1a',...shared}).success).toBe(false);
    await expect(f.service.create(f.eventId,f.scope,f.client)).rejects.toMatchObject({code:'PRICING_MANIFEST_UNSUPPORTED'});
  });
  test('r2 preserves a real analyzer-generated nonempty production complete negative exactly',async()=>{
    const f=await setup(),capture=clone(f.captures.get(f.eventId)),v=await f.completeR2(),e=v.evidence[0],m=e.manifest;
    expect(v.data.result).toEqual(analyzeComparablePrices(capture.analysis_input));expect(v.data.result).toEqual(capture.outcome.result);
    expect(v.data.result).toMatchObject({status:'insufficient_data',statistics:null,evaluation_stage:'cohort',
      data_source:{population:'marketplace_public_listings'},accounting:{counts_state:'exact',cohort_state:'complete',candidate_count:3,sample_count:0}});
    expect(v.data.result.reasons).toEqual(['SOURCE_PROVENANCE_UNVERIFIED','UNRESOLVED_COMPARABILITY',
      'UNKNOWN_PRICE_FRESHNESS','NO_COMPARABLE_SAMPLES','INSUFFICIENT_SAMPLES','INSUFFICIENT_PROVIDERS']);
    expect(m).toMatchObject({manifest_version:r2.MANIFEST_VERSION,receipt_version:'pricing-acquisition-receipt-v1',
      kind:'complete_cohort',has_more:false,population_provenance_state:'production_unverified',source_population_attestation:null});
    expect(receiptOf(m)).toEqual(capture.outcome.private_manifest);expect(m.receipt_digest).toBe(digest(capture.outcome.private_manifest));
    expect(e).toMatchObject({evidence_version:r2.EVIDENCE_VERSION,source_binding_version:r2.SOURCE_BINDING_VERSION,
      population_provenance_state:'production_unverified',source_snapshot_digest:m.source_snapshot_digest});
    expect(e.manifest_digest).toBe(digest(m));expect(r2.envelopeR2Schema.safeParse(v).success).toBe(true);
    expect(f.captures.get(f.eventId)).toEqual(capture);expect((await f.r2Service.verifyEvent(f.eventId,f.scope,f.client)).kind).toBe('current');
  });
  test('r2 synthetic positive stays explicitly synthetic and uses the original fixture commitment',async()=>{
    const f=await setup({production:false}),v=await f.completeR2(),e=v.evidence[0];
    expect(e.manifest.population_provenance_state).toBe('synthetic_fixture');
    expect(e.manifest.source_population_attestation).toBe(r2.SYNTHETIC_COMMITMENT);
    expect(v.data.result).toMatchObject({status:'ok',data_source:{population:'synthetic_fixture'},statistics:{median:{rounded_minor:'200'}}});
    expect(v.data.result.limitations).toContain('SYNTHETIC_DEMONSTRATION_ONLY');
    expect(old.envelopeSchema.safeParse(v).success).toBe(false);
    await expect(f.service.verifyEvent(f.eventId,f.scope,f.client)).rejects.toBeDefined();
  });
  test.each([{state:'missing'},{state:'unapproved',policy_id:'pending'}])('r2 %j remains not-acquired without leaves',async policyState=>{
    const f=await setup({production:true,policyState}),v=await f.completeR2();
    expect(v.evidence[0].manifest).toMatchObject({kind:'assessment_only',population_provenance_state:'not_acquired',
      leaves:[],source_acquired_at:null,source_snapshot_digest:null,membership_digest:null,source_population_attestation:null});
    expect(v.data.result.reasons).toEqual(['POLICY_NOT_APPROVED']);expect(v.data.result.statistics).toBeNull();
  });
  test.each(['statistics','ok'])('null attestation with %s monetary release is rejected',async attack=>{
    const f=await setup(),v=await f.completeR2(),positive=await setup({production:false}),p=await positive.completeR2();
    if(attack==='statistics')v.data.result.statistics=p.data.result.statistics;
    else v.data.result.status='ok';
    rehash(v);expect(r2.envelopeR2Schema.safeParse(v).success).toBe(false);
    await expect(f.r2Service.verifyEvent(f.eventId,f.scope,f.client)).rejects.toBeDefined();
  });
  test.each(['missing','unknown','synthetic','not_acquired','verified_production'])('production cannot assert %s state',async attack=>{
    const f=await setup(),v=await f.completeR2(),m=v.evidence[0].manifest;
    if(attack==='missing')delete m.population_provenance_state;
    else m.population_provenance_state=attack==='synthetic'?'synthetic_fixture':attack;
    v.evidence[0].population_provenance_state=m.population_provenance_state;rehash(v);
    expect(r2.envelopeR2Schema.safeParse(v).success).toBe(false);
  });
  test('synthetic source cannot claim production_unverified even with a null attestation',async()=>{
    const f=await setup({production:false}),v=await f.completeR2(),e=v.evidence[0];
    e.population_provenance_state=e.manifest.population_provenance_state='production_unverified';
    e.manifest.source_population_attestation=null;rehash(v);expect(r2.envelopeR2Schema.safeParse(v).success).toBe(false);
  });
  test.each(['fabricated','fixture'])('production %s attestation is rejected without a verified branch',async attack=>{
    const f=await setup(),v=await f.completeR2();
    v.evidence[0].manifest.source_population_attestation=attack==='fixture'?r2.SYNTHETIC_COMMITMENT:digest('fabricated');rehash(v);
    expect(r2.envelopeR2Schema.safeParse(v).success).toBe(false);
  });
  test('aggregate provenance must equal the Manifest provenance, not a caller assertion',async()=>{
    const f=await setup(),v=await f.completeR2();v.evidence[0].population_provenance_state='synthetic_fixture';
    expect(r2.envelopeR2Schema.safeParse(v).success).toBe(false);
  });
  test.each(['receipt','manifest','aggregate','binding'])('exact %s version is mandatory',async field=>{
    const f=await setup(),v=await f.completeR2(),e=v.evidence[0];
    if(field==='receipt')e.manifest.receipt_version='pricing-acquisition-receipt-v2';
    if(field==='manifest')e.manifest.manifest_version='pricing-provenance-manifest-v1a';
    if(field==='aggregate')e.evidence_version='pricing-aggregate-evidence-v1a';
    if(field==='binding')e.source_binding_version='pricing-acquisition-to-manifest-v1';
    rehash(v);expect(r2.envelopeR2Schema.safeParse(v).success).toBe(false);
    await expect(f.r2Service.verifyEvent(f.eventId,f.scope,f.client)).rejects.toBeDefined();
  });
  test('arbitrary future versions and r2 fields on old schemas are rejected',async()=>{
    const f=await setup({production:false}),v=await f.complete();
    v.evidence[0].manifest.population_provenance_state='synthetic_fixture';
    expect(old.envelopeSchema.safeParse(v).success).toBe(false);
    const g=await setup(),r=await g.completeR2();r.evidence[0].evidence_version='pricing-aggregate-evidence-v999';
    await expect(g.r2Service.verifyEvent(g.eventId,g.scope,g.client)).rejects.toBeDefined();
  });
  test.each(['snapshot','membership','receipt_digest','manifest_digest'])('tampered %s commitment fails',async field=>{
    const f=await setup(),v=await f.completeR2(),e=v.evidence[0],m=e.manifest;
    if(field==='snapshot'){m.source_snapshot_digest=digest('changed');e.source_snapshot_digest=m.source_snapshot_digest;rehash(v);}
    if(field==='membership')m.membership_digest=digest('changed');
    if(field==='receipt_digest')m.receipt_digest=digest('changed');
    if(field==='manifest_digest')e.manifest_digest=digest('changed');
    await expect(f.r2Service.verifyEvent(f.eventId,f.scope,f.client)).rejects.toBeDefined();
  });
  test.each(['added','deleted','changed'])('coherently rehashed %s leaf still fails original captured source',async attack=>{
    const f=await setup(),v=await f.completeR2(),m=v.evidence[0].manifest;
    if(attack==='added')m.leaves.push({service_id:uuid(90000),source_leaf_digest:digest('extra')});
    if(attack==='deleted')m.leaves.pop();
    if(attack==='changed')m.leaves[0].source_leaf_digest=digest('changed');
    rehash(v);await expect(f.r2Service.verifyEvent(f.eventId,f.scope,f.client)).rejects.toBeDefined();
  });
  test('new source membership invalidates an unchanged production negative result',async()=>{
    const f=await setup(),v=await f.completeR2(),ledger=await f.r2Ledger(),replacement=await setup({production:true,rows:[row(),row(1),row(2),row(3)]});
    f.captures.set(f.eventId,replacement.captures.get(replacement.eventId));
    await expect(ledger.resolve(v.data.insight_ref)).rejects.toBeDefined();
  });
  test('rehashed synthetic numerical forgery is schema-consistent but fails original capture',async()=>{
    const f=await setup({production:false}),v=await f.completeR2();
    v.data.result.statistics.median={exact_minor:{numerator:'201',denominator:'1'},rounded_minor:'201'};rehash(v);
    expect(r2.envelopeR2Schema.safeParse(v).success).toBe(true);
    await expect(f.r2Service.verifyEvent(f.eventId,f.scope,f.client)).rejects.toMatchObject({code:'PRICING_EVIDENCE_MISMATCH'});
  });
  test('an invented receipt alone, or absent original capture, cannot mint r2 evidence',async()=>{
    const f=await setup(),receipt=f.captures.get(f.eventId).outcome.private_manifest;
    expect(receiptSchema.safeParse(receipt).success).toBe(true);
    await expect(f.r2Service.create(receipt,f.scope,f.client)).rejects.toBeDefined();
    f.captures.delete(f.eventId);await expect(f.completeR2()).rejects.toBeDefined();
  });
  test('caller provenance flags cannot alter server-derived state or approval',async()=>{
    const f=await setup(),v=await f.r2Service.create(f.eventId,f.scope,f.client,{population_provenance_state:'verified_production'});
    expect(v.evidence[0].population_provenance_state).toBe('production_unverified');expect(v.data.result.statistics).toBeNull();
    f.captures.get(f.eventId).population_provenance_state='synthetic_fixture';
    await expect(f.completeR2()).rejects.toBeDefined();
  });
  test.each(['user_id','conversation_id','turn_id','task_revision','location'])('wrong %s invalidates a selected r2 negative',async field=>{
    const f=await setup(),v=await f.completeR2(),ledger=await f.r2Ledger();let scope=f.scope;
    if(field==='task_revision')scope={...scope,task_revision:2};
    else if(field==='location')f.owned.state.metadata.location_authority.revision=2;
    else scope={...scope,[field]:uuid(99000)};
    await expect(ledger.resolve(v.data.insight_ref,scope,f.client)).rejects.toBeDefined();
  });
  test('expiry equality and older revisions grant only non-authoritative history',async()=>{
    const f=await setup(),v=await f.completeR2(),ledger=await f.r2Ledger();f.setTime(v.expires_at);
    await expect(ledger.resolve(v.data.insight_ref)).rejects.toMatchObject({code:'PRICING_SELECTOR_INVALID'});
    expect(await ledger.selectors()).toEqual([]);expect((await f.r2Ledger()).historical()[0]).toEqual({historical:true,
      authoritative:false,outcome:'insufficient_data',computed_at:v.observed_at,expires_at:v.expires_at});
    const g=await setup();await g.completeR2();g.scope.task_revision=2;g.owned.state.metadata.revision=2;
    expect(await (await g.r2Ledger()).selectors()).toEqual([]);
  });
  test('changing or extending original expiry fails after coherent result rehash',async()=>{
    const f=await setup(),v=await f.completeR2();v.expires_at='2026-10-20T00:02:00.000Z';
    v.evidence[0].expires_at=v.data.result.expires_at=v.expires_at;rehash(v);
    await expect(f.r2Service.verifyEvent(f.eventId,f.scope,f.client)).rejects.toMatchObject({code:'PRICING_EVIDENCE_MISMATCH'});
  });
  test('production truncated and empty-without-provenance-reason remain explicitly unsupported',async()=>{
    const f=await setup({production:true,rows:Array.from({length:257},(_,i)=>row(i))});
    expect(f.captures.get(f.eventId).outcome.result.reasons).toEqual(['COHORT_TRUNCATED']);
    await expect(f.completeR2()).rejects.toMatchObject({code:'PRICING_MANIFEST_UNSUPPORTED'});
    const g=await setup({production:true,rows:[]});
    expect(g.captures.get(g.eventId).outcome.result.reasons).not.toContain('SOURCE_PROVENANCE_UNVERIFIED');
    await expect(g.completeR2()).rejects.toMatchObject({code:'PRICING_MANIFEST_UNSUPPORTED'});
  });
  test('synthetic sentinel stays truncated, non-numerical and fully committed',async()=>{
    const f=await setup({production:false,rows:Array.from({length:257},(_,i)=>row(i))}),v=await f.completeR2();
    expect(v.evidence[0].manifest).toMatchObject({kind:'truncated_prefix',has_more:true,population_provenance_state:'synthetic_fixture'});
    expect(v.evidence[0].manifest.leaves).toHaveLength(256);expect(v.data.result.statistics).toBeNull();
    expect(v.data.result.accounting.sample_count).toBeNull();expect(Buffer.byteLength(JSON.stringify(v.evidence[0].manifest))).toBeLessThanOrEqual(48000);
    expect(Buffer.byteLength(JSON.stringify(v))).toBeLessThanOrEqual(60000);
  });
  test('unavailable source remains an error, never an acquired negative cohort',async()=>{
    const f=await setup();f.h.repository.readCohort.mockRejectedValue(Error('offline source failure'));
    const outcome=await f.h.run();expect(outcome.kind).toBe('unavailable');f.captures.get(f.eventId).outcome=outcome;
    await expect(f.completeR2()).rejects.toMatchObject({code:'PRICING_ANALYSIS_REQUIRED'});
  });
  test('production negative selector projection is non-numerical and leaks no private source records',async()=>{
    const f=await setup(),v=await f.completeR2(),ledger=await f.r2Ledger(),out=await ledger.resolve(v.data.insight_ref);
    expect(out.result.status).toBe('insufficient_data');expect(out.result.statistics).toBeNull();
    expect(out.result.reasons[0]).toBe('SOURCE_PROVENANCE_UNVERIFIED');expect(out.repeat_acquisition_allowed).toBe(false);
    expect(JSON.stringify(out)).not.toMatch(/manifest|receipt_digest|population_provenance_state|source_snapshot|membership_digest|owner_scope|user_id|conversation_id|turn_id|service_id|provider_id|price_minor|latitude|longitude|location_ref|approval/);
    expect(Buffer.byteLength(JSON.stringify(out))).toBeLessThanOrEqual(8000);
    expect(Object.keys(ledger)).toEqual(['selectors','historical','resolve']);
  });
  test('r2 evidence is not a recommendation fact, legacy tool result, public response or terminal decision',async()=>{
    const f=await setup(),v=await f.completeR2();expect(evidenceSchema.safeParse(v.evidence[0]).success).toBe(false);
    expect(()=>validateToolResult(v)).toThrow();expect(Object.keys(registry)).toHaveLength(6);
    expect(publicResponseSchema.safeParse({status:'pricing_analysis',pricing:v.data.result}).success).toBe(false);
    expect(decisionSchema.safeParse({status:'pricing_analysis',insight_ref:v.data.insight_ref}).success).toBe(false);
  });
  test('new evidence factory and existing Pricing staging remain default-disabled',async()=>{
    const f=await setup(),closed=createPricingEvidenceR2Service({...f.deps,mode:undefined});
    await expect(closed.create(f.eventId,f.scope,f.client)).rejects.toMatchObject({code:'PRICING_EVIDENCE_DISABLED'});
    expect(f.authorityProvider.resolve).not.toHaveBeenCalled();
    const staged=ownedFixture();expect(await staged.stage.nativeTools(staged.scope,staged.client,staged.runtime)).toHaveLength(7);
    const {createPricingStagingDispatcher}=require('../../src/ai-v3/tools/pricing-staging-dispatcher');
    const disabled=createPricingStagingDispatcher({...staged.options,mode:undefined});
    expect(await disabled.nativeTools(staged.scope,staged.client,staged.runtime)).toHaveLength(6);
    expect((await disabled.dispatchModel('get_market_price_insights',{},staged.scope,staged.client,staged.runtime)).error_code).toBe('PRICING_DISABLED');
  });
  test('unknown Manifest and aggregate fields are never stripped',async()=>{
    const f=await setup(),v=await f.completeR2();v.evidence[0].manifest.certified=true;rehash(v);
    expect(r2.envelopeR2Schema.safeParse(v).success).toBe(false);
    delete v.evidence[0].manifest.certified;rehash(v);v.evidence[0].verified_production=true;
    expect(r2.envelopeR2Schema.safeParse(v).success).toBe(false);
  });
  test('r2 requires the existing provenance reason, never a post-analysis substitute',async()=>{
    const f=await setup(),v=await f.completeR2();v.data.result.reasons.shift();rehash(v);
    expect(r2.envelopeR2Schema.safeParse(v).success).toBe(false);
    f.captures.get(f.eventId).outcome.result.reasons.shift();
    f.records.get(f.eventId).status='processing';f.records.get(f.eventId).result=null;
    await expect(f.completeR2()).rejects.toMatchObject({code:'PRICING_RESULT_MISMATCH'});
  });
  test('changing policy or source-context bindings invalidates the current r2 selector',async()=>{
    const f=await setup(),v=await f.completeR2(),ledger=await f.r2Ledger();f.h.input.policy={state:'unapproved',policy_id:'revoked'};
    await expect(ledger.resolve(v.data.insight_ref)).rejects.toBeDefined();
  });
  test('future observed time and missing aggregate provenance field fail',async()=>{
    const f=await setup(),v=await f.completeR2();delete v.evidence[0].population_provenance_state;
    expect(r2.envelopeR2Schema.safeParse(v).success).toBe(false);
    const g=await setup(),w=await g.completeR2();g.setTime('2026-10-19T23:59:59.999Z');
    await expect(g.r2Service.verifyEvent(g.eventId,g.scope,g.client)).rejects.toMatchObject({code:'PRICING_SOURCE_FUTURE'});
  });
  test('256 production retained leaves stay bounded without a numerical release',async()=>{
    const f=await setup({production:true,rows:Array.from({length:256},(_,i)=>row(i))}),v=await f.completeR2();
    expect(v.evidence[0].manifest.leaves).toHaveLength(256);expect(v.data.result.statistics).toBeNull();
    expect(Buffer.byteLength(JSON.stringify(v.evidence[0].manifest))).toBeLessThanOrEqual(48000);
    expect(Buffer.byteLength(JSON.stringify(v))).toBeLessThanOrEqual(60000);
  });
  test('r2 contract contains no runtime, database, public renderer or external service import',()=>{
    const source=fs.readFileSync(path.resolve(__dirname,'../../src/ai-v3/schemas/pricing-evidence-r2.schema.js'),'utf8');
    expect(source).not.toMatch(/require\(['"][^'"]*(?:database|openai|stripe|registry|dispatcher|response-mapper|conversation\.service)/);
    expect(source).not.toMatch(/process\.env|Date\.now|\b(?:fetch|connect|listen)\s*\(/);
  });
});
