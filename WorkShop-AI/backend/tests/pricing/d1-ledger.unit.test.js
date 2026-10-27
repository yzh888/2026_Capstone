'use strict';

const fs=require('node:fs');
const path=require('node:path');
const {fixture}=require('./d1-fixture');
const {clone,uuid,seal}=require('./helpers');
const {row}=require('./slice-b-helpers');
const {loadPricingEvidenceLedger}=require('../../src/ai-v3/orchestration/pricing-evidence-ledger');
const {loadEvidenceLedger}=require('../../src/ai-v3/orchestration/evidence-ledger');
const {createToolEventRepository}=require('../../src/ai-v3/repositories/tool-event.repository');
const {validateToolResult}=require('../../src/ai-v3/schemas/tool-results.schemas');
const {evidenceSchema}=require('../../src/ai-v3/schemas/evidence.schema');
const {registry}=require('../../src/ai-v3/tools/registry');
const {boundedParse,modelObservationSchema,analyticalDigest,membershipDigest}=require('../../src/ai-v3/schemas/pricing-evidence.schema');
const {digest}=require('../../src/pricing/primitives');

describe('D1: separate Pricing ledger and selectors without publication authority',()=>{
  test('valid selector resolves an explicitly synthetic analytical summary without private fields',async()=>{
    const f=await fixture(),v=await f.complete(),ledger=await f.ledger(),id=v.data.insight_ref;
    expect(await ledger.selectors()).toEqual([id]);const projection=await ledger.resolve(id);
    expect(projection.result.status).toBe('ok');expect(projection.result.data_source.population).toBe('synthetic_fixture');
    expect(projection.result.limitations).toContain('SYNTHETIC_DEMONSTRATION_ONLY');expect(projection.insight_ref).toBe(id);
    const wire=JSON.stringify(projection);expect(wire).not.toMatch(/manifest|source_snapshot|membership_digest|owner_scope|user_id|conversation_id|turn_id|provider_id|service_id|latitude|longitude|location_ref|approval|source_record/);
    expect(Buffer.byteLength(wire)).toBeLessThanOrEqual(8000);
    projection.result.statistics.median.rounded_minor='999';expect((await ledger.resolve(id)).result.statistics.median.rounded_minor).toBe('200');
  });
  test('owned insufficient-data selector remains successful analytical evidence',async()=>{
    const f=await fixture({production:true,policyState:{state:'missing'}}),v=await f.complete(),ledger=await f.ledger();
    const out=await ledger.resolve(v.data.insight_ref);expect(out.status).toBe('ok');expect(out.result.status).toBe('insufficient_data');
    expect(out.result.statistics).toBeNull();expect(out.result.accounting.sample_count).toBeNull();
    expect(out.result.reasons).toContain('POLICY_NOT_APPROVED');
  });
  test.each(['user_id','conversation_id','turn_id'])('wrong %s cannot select owned evidence',async field=>{
    const f=await fixture(),v=await f.complete(),ledger=await f.ledger();
    await expect(ledger.resolve(v.data.insight_ref,{...f.scope,[field]:uuid(9999)})).rejects.toBeDefined();
  });
  test('foreign event identity does not leak as history',async()=>{
    const f=await fixture();await f.complete();f.records.get(f.eventId).conversation_id=uuid(9999);
    await expect(f.ledger()).rejects.toMatchObject({code:'PRICING_EVENT_MISMATCH'});
  });
  test('wrong task revision and location epoch never retain current authority',async()=>{
    const f=await fixture(),v=await f.complete(),ledger=await f.ledger();f.owned.state.metadata.revision=2;
    await expect(ledger.resolve(v.data.insight_ref)).rejects.toBeDefined();
    const g=await fixture(),w=await g.complete(),second=await g.ledger();g.owned.state.metadata.location_authority.revision=2;
    await expect(second.resolve(w.data.insight_ref)).rejects.toBeDefined();
  });
  test('changing current context or approved policy invalidates the selector',async()=>{
    const f=await fixture(),v=await f.complete(),ledger=await f.ledger();
    f.h.input.context.comparison.scope.label='Changed trusted scope';seal(f.h.input);
    await expect(ledger.resolve(v.data.insight_ref)).rejects.toBeDefined();
    const g=await fixture(),w=await g.complete(),other=await g.ledger();g.h.input.policy={state:'unapproved',policy_id:'revoked'};
    await expect(other.resolve(w.data.insight_ref)).rejects.toBeDefined();
  });
  test('expiry equality is historical, not a refreshed selector or extended expiry',async()=>{
    const f=await fixture(),v=await f.complete(),ledger=await f.ledger();f.setTime(v.expires_at);
    expect(await ledger.selectors()).toEqual([]);await expect(ledger.resolve(v.data.insight_ref)).rejects.toMatchObject({code:'PRICING_SELECTOR_INVALID'});
    const expired=await f.ledger();expect(await expired.selectors()).toEqual([]);
    expect(expired.historical()).toEqual([{historical:true,authoritative:false,outcome:'ok',computed_at:v.observed_at,expires_at:v.expires_at}]);
    expect(f.records.get(f.eventId).result.expires_at).toBe(v.expires_at);
  });
  test('older revision history has no selector and no monetary projection',async()=>{
    const f=await fixture(),v=await f.complete();f.owned.state.metadata.revision=2;f.scope.task_revision=2;
    const ledger=await f.ledger();expect(await ledger.selectors()).toEqual([]);expect(ledger.historical()[0].authoritative).toBe(false);
    expect(JSON.stringify(ledger.historical())).not.toContain('statistics');await expect(ledger.resolve(v.data.insight_ref)).rejects.toBeDefined();
  });
  test('coherently extended stored expiry fails against original source result',async()=>{
    const f=await fixture(),v=await f.complete();v.expires_at='2026-10-20T00:10:00.000Z';
    v.evidence[0].expires_at=v.expires_at;v.data.result.expires_at=v.expires_at;
    v.evidence[0].result_digest=digest(v.data.result);v.evidence[0].analytical_digest=analyticalDigest(v.data.result);
    await expect(f.ledger()).rejects.toMatchObject({code:'PRICING_EVIDENCE_MISMATCH'});
  });
  test.each(['processing','failed','interrupted'])('%s event has no current analytical evidence',async status=>{
    const f=await fixture();f.records.get(f.eventId).status=status;const ledger=await f.ledger();expect(await ledger.selectors()).toEqual([]);
  });
  test('forged selector and duplicate event IDs fail closed',async()=>{
    const f=await fixture();await f.complete();const ledger=await f.ledger();await expect(ledger.resolve(uuid(9999))).rejects.toBeDefined();
    f.eventRepository.listPricingIds.mockResolvedValue([f.eventId,f.eventId]);await expect(f.ledger()).rejects.toBeDefined();
  });
  test('selector enumeration rechecks revoked authority, not only cached expiry',async()=>{
    const f=await fixture();await f.complete();const ledger=await f.ledger();f.owned.active=false;
    await expect(ledger.selectors()).rejects.toBeDefined();
  });
  test('default-disabled ledger cannot load events',async()=>{
    const f=await fixture();await expect(loadPricingEvidenceLedger({scope:f.scope,client:f.client,eventRepository:f.eventRepository,
      evidenceService:f.service,clock:f.deps.clock})).rejects.toMatchObject({code:'PRICING_EVIDENCE_DISABLED'});
    expect(f.eventRepository.listPricingIds).not.toHaveBeenCalled();
  });
  test('coherently changed manifest leaf fails against independently loaded source capture',async()=>{
    const f=await fixture(),v=await f.complete(),m=v.evidence[0].manifest;
    m.leaves[0].source_leaf_digest=digest('changed');m.membership_digest=membershipDigest(m);v.evidence[0].manifest_digest=digest(m);
    await expect(f.ledger()).rejects.toMatchObject({code:'PRICING_EVIDENCE_MISMATCH'});
  });
  test('changed complete membership invalidates an unchanged statistical median',async()=>{
    const f=await fixture(),v=await f.complete(),ledger=await f.ledger();
    const replacement=await fixture({rows:[row(),row(1),row(2),{...row(3),price_minor:'200'}]});
    f.captures.set(f.eventId,replacement.captures.get(replacement.eventId));
    await expect(ledger.resolve(v.data.insight_ref)).rejects.toBeDefined();
  });
  test('256 retained leaves fit manifest/event/model bounds; 21 event IDs do not silently truncate',async()=>{
    const f=await fixture({rows:Array.from({length:256},(_,i)=>row(i))}),v=await f.complete();
    expect(Buffer.byteLength(JSON.stringify(v.evidence[0].manifest))).toBeLessThanOrEqual(48000);
    expect(Buffer.byteLength(JSON.stringify(v))).toBeLessThanOrEqual(60000);
    const ledger=await f.ledger();expect(Buffer.byteLength(JSON.stringify(await ledger.resolve(v.data.insight_ref)))).toBeLessThanOrEqual(8000);
    f.eventRepository.listPricingIds.mockResolvedValue(Array.from({length:21},(_,i)=>uuid(20000+i)));
    await expect(f.ledger()).rejects.toMatchObject({code:'PRICING_RESOURCE_LIMIT'});
  });
  test('oversized projection is rejected before it can enter model context',async()=>{
    const f=await fixture(),v=await f.complete(),p=await (await f.ledger()).resolve(v.data.insight_ref);
    expect(()=>boundedParse(modelObservationSchema,{...p,private_padding:'x'.repeat(8001)},8000)).toThrow(expect.objectContaining({code:'PRICING_RESOURCE_LIMIT'}));
  });
  test('no legacy fact, candidate, need citation or live registration is added',async()=>{
    const f=await fixture(),before=await loadEvidenceLedger(f.owned.scope,createToolEventRepository(),f.client,Date.parse('2026-10-20T00:00:00.000Z'));
    const v=await f.complete(),pricing=await f.ledger();await pricing.resolve(v.data.insight_ref);
    expect(Object.keys(pricing)).toEqual(['selectors','historical','resolve']);expect(before.facts.size).toBe(0);expect(before.candidates.size).toBe(0);
    expect(Object.keys(registry)).toHaveLength(6);expect(()=>validateToolResult(v)).toThrow();
    expect(evidenceSchema.safeParse(v.evidence[0]).success).toBe(false);
    expect(evidenceSchema.safeParse({id:uuid(99),provider_id:uuid(98),service_id:uuid(97),source_table:'services',
      source_record_id:uuid(97),source_updated_at:null,fact_path:'/service/price_minor',fact_value:v.data.result.statistics,
      epistemic_status:'derived',query_context_hash:digest('query')}).success).toBe(false);
  });
  test('new modules have no pool, SDK, runtime, write service or public-response import',()=>{
    const root=path.resolve(__dirname,'../../src/ai-v3');
    for(const file of ['schemas/pricing-evidence.schema.js','services/pricing-evidence.service.js',
      'orchestration/pricing-evidence-ledger.js','services/pricing-admission.service.js']){
      const source=fs.readFileSync(path.join(root,file),'utf8');
      expect(source).not.toMatch(/require\(['"][^'"]*(?:database|openai|stripe|responses-client|workflow|registry|response-mapper|conversation\.service)/);
      expect(source).not.toMatch(/process\.env|Date\.now|\b(?:fetch|connect|listen|saveWorking|createResponse)\s*\(/);
      expect(source).not.toMatch(/\b(?:INSERT INTO|UPDATE ai_|DELETE FROM|CREATE TABLE|ALTER TABLE)\b/);
    }
  });
});
