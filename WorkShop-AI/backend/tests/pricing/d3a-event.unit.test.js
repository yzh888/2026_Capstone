'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {setup}=require('./d3a-fixture');
const {clone,uuid,seal}=require('./helpers');
const {row}=require('./slice-b-helpers');
const {digest,canonicalStringify}=require('../../src/pricing/primitives');
const {SQL,createPricingEventRepository}=require('../../src/ai-v3/repositories/pricing-event.repository');
const {storageRecordSchema,MAX_RESULT_BYTES,MAX_EVENT_BYTES}=require('../../src/ai-v3/schemas/pricing-storage.schema');
const {createPricingEvidenceR2Service}=require('../../src/ai-v3/services/pricing-evidence.service');
const {loadPricingEvidenceLedger}=require('../../src/ai-v3/orchestration/pricing-evidence-ledger');
const {createPricingGroundingService}=require('../../src/ai-v3/services/pricing-grounding.service');
const {validateToolResult}=require('../../src/ai-v3/schemas/tool-results.schemas');
const {registry}=require('../../src/ai-v3/tools/registry');
const {createToolEventRepository}=require('../../src/ai-v3/repositories/tool-event.repository');
async function completed(options){const f=await setup(options),r=await f.reserve();const e=await f.complete(r.event.id);return {...f,event:e};}
function reader(f,bound=f.restart().bound){return createPricingEvidenceR2Service({...f.deps,eventRepository:bound.eventRepository,sourceCapture:bound.sourceCapture});}
describe('D3-A private durable event/capture adapter through mocked SQL clients',()=>{
  test.each(['v1a','r2'])('versioned %s capture recovers after independent adapter/client restart',async version=>{
    const f=await setup(),reserved=await f.reserve(),repo=f.restart({evidenceVersion:version});
    const event=await f.transaction(c=>repo.bound.completeSuccess(reserved.event.id,f.capture,c));
    f.captures.clear();f.records.clear();const restart=f.restart(),c=f.client();
    const out=await reader(f,restart.bound).verifyEvent(event.id,f.scope,c);
    expect(out.kind).toBe('current');expect(out.envelope.evidence[0].evidence_version).toBe('pricing-aggregate-evidence-v1a'+(version==='r2'?'-r2':''));
    const recovered=await restart.bound.sourceCapture.load(await restart.bound.eventRepository.get(event.id,c),c);
    expect(recovered).toEqual(f.capture);expect(recovered).not.toBe(f.capture);
    const raw=f.shared.rows[0];expect(Buffer.byteLength(canonicalStringify(raw.result))).toBeLessThanOrEqual(MAX_RESULT_BYTES);
    expect(Buffer.byteLength(canonicalStringify(raw))).toBeLessThanOrEqual(MAX_EVENT_BYTES);
    expect(raw.result.storage_version).toBe('pricing-event-source-record-v1');expect(raw.result.capture_digest).toBe(digest(f.capture));
  });
  test('production r2 original negative persists without attestation fabrication',async()=>{
    const f=await completed({production:true}),value=await reader(f).verifyEvent(f.event.id,f.scope,f.client());
    expect(value.kind).toBe('current');expect(value.envelope.data.result.statistics).toBeNull();
    expect(value.envelope.evidence[0].manifest.population_provenance_state).toBe('production_unverified');
    expect(value.envelope.evidence[0].manifest.source_population_attestation).toBeNull();
  });
  test.each(['user_id','conversation_id','turn_id','task_revision','location','context','old_turn'])('private capture rejects wrong %s before returning rows',async field=>{
    const f=await completed();let scope=f.scope;
    if(['user_id','conversation_id','turn_id'].includes(field))scope={...scope,[field]:uuid(999)};
    if(field==='task_revision')scope={...scope,task_revision:2};
    if(field==='location')f.owned.state.metadata.location_authority.revision=2;
    if(field==='context')f.h.input.context.comparison.scope.label='changed';
    if(field==='old_turn')f.owned.turn.processing_status='completed';
    const bound=f.repository.bind(scope,f.runtime);
    await expect(bound.eventRepository.get(f.event.id,f.client())).rejects.toBeDefined();
    await expect(bound.sourceCapture.load(f.event,f.client())).rejects.toBeDefined();
  });
  test('expired captures never become historical/customer read access',async()=>{
    const f=await completed();f.setTime(f.event.result.expires_at);
    await expect(f.bound.eventRepository.get(f.event.id,f.client())).rejects.toBeDefined();
    await expect(f.bound.sourceCapture.load(f.event,f.client())).rejects.toBeDefined();
  });
  test('turn deadline earlier than caller runtime also bounds an in-flight read',async()=>{
    const f=await completed();f.owned.turn.execution_metadata.deadline_at='2026-10-20T00:00:01.000Z';
    f.shared.overrides.set(SQL.get,async()=>{f.setTime('2026-10-20T00:00:01.000Z');return {rows:[clone(f.shared.rows[0])]};});
    await expect(f.bound.eventRepository.get(f.event.id,f.client())).rejects.toMatchObject({code:'PRICING_TIMEOUT'});
  });
  test.each(['missing','changed','rehashed','foreign','oversized','private_field'])('%s original capture fails closed',async attack=>{
    const f=await completed(),record=f.shared.rows[0].result;
    if(attack==='missing')record.original_capture=null;
    if(attack==='changed'||attack==='rehashed')record.original_capture.acquisition.rows[0].price_minor='999';
    if(attack==='rehashed')record.capture_digest=digest(record.original_capture);
    if(attack==='foreign')record.owner_scope.user_id=uuid(999);
    if(attack==='oversized')record.original_capture.padding='x'.repeat(65537);
    if(attack==='private_field')record.original_capture.acquisition.rows[0].customer_quote_id=uuid(888);
    await expect(reader(f).verifyEvent(f.event.id,f.scope,f.client())).rejects.toBeDefined();
  });
  test.each(['storage','evidence','manifest','tool'])('exact %s version is required',async kind=>{
    const f=await completed(),record=f.shared.rows[0].result;
    if(kind==='storage')record.storage_version='pricing-event-source-record-v2';
    if(kind==='evidence')record.envelope.evidence[0].evidence_version='pricing-aggregate-evidence-v999';
    if(kind==='manifest')record.envelope.evidence[0].manifest.manifest_version='pricing-provenance-manifest-v1a';
    if(kind==='tool')f.shared.rows[0].tool_version='future-version';
    await expect(f.bound.eventRepository.get(f.event.id,f.client())).rejects.toBeDefined();
  });
  test('duplicate IDs and ambiguous insight selectors reject with bounded queries',async()=>{
    const f=await completed();f.shared.overrides.set(SQL.get,async()=>({rows:[clone(f.shared.rows[0]),clone(f.shared.rows[0])]}));
    await expect(f.bound.eventRepository.get(f.event.id,f.client())).rejects.toMatchObject({code:'PRICING_EVENT_AMBIGUOUS'});
    f.shared.overrides.clear();f.shared.rows.push({...clone(f.shared.rows[0]),id:uuid(999)});
    await expect(f.bound.eventRepository.findInsightEvent(f.scope,f.event.result.data.insight_ref,f.client())).rejects.toMatchObject({code:'PRICING_EVENT_AMBIGUOUS'});
    f.shared.overrides.set(SQL.ids,async()=>({rows:[{id:f.event.id},{id:f.event.id}]}));
    await expect(f.bound.eventRepository.listPricingIds(f.scope,f.client())).rejects.toMatchObject({code:'PRICING_EVENT_AMBIGUOUS'});
    expect(SQL.insight).toContain('LIMIT 2');expect(SQL.ids).toContain('LIMIT 21');
  });
  test('21 event IDs cannot be silently dropped',async()=>{
    const f=await completed();f.shared.overrides.set(SQL.ids,async()=>({rows:Array.from({length:21},(_,i)=>({id:uuid(99000+i)}))}));
    await expect(f.bound.eventRepository.listPricingIds(f.scope,f.client())).rejects.toMatchObject({code:'PRICING_RESOURCE_LIMIT'});
  });
  test.each(['processing','failed','interrupted'])('%s record never creates evidence',async status=>{
    const f=await setup(),r=await f.reserve();
    if(status==='failed')await f.transaction(c=>f.bound.completeError(r.event.id,'PRICING_SOURCE_UNAVAILABLE',c));
    if(status==='interrupted')await createToolEventRepository().interruptProcessing(f.client(),f.scope.conversation_id);
    expect((await reader(f).verifyEvent(r.event.id,f.scope,f.client())).kind).toBe('not_completed');
    await expect(f.bound.sourceCapture.load(r.event,f.client())).rejects.toBeDefined();
  });
  test('completed record cannot be overwritten or carry a raw legacy result',async()=>{
    const f=await completed();await expect(f.complete(f.event.id)).rejects.toMatchObject({code:'PRICING_EVENT_TERMINAL'});
    f.shared.rows[0].result=f.event.result;
    await expect(f.bound.eventRepository.get(f.event.id,f.client())).rejects.toBeDefined();
  });
  test('capture/result/Manifest mismatch never passes a self-consistent capture hash',async()=>{
    const f=await completed(),record=f.shared.rows[0].result;
    record.original_capture.analysis_input.batch.candidates.pop();record.capture_digest=digest(record.original_capture);
    await expect(f.bound.eventRepository.get(f.event.id,f.client())).rejects.toBeDefined();
  });
  test('oversized full cohort is rejected without truncating the capture or clearing attempt',async()=>{
    const f=await setup({rows:Array.from({length:256},(_,i)=>row(i))}),r=await f.reserve();
    await expect(f.complete(r.event.id)).rejects.toMatchObject({code:'PRICING_RESOURCE_LIMIT'});
    expect(f.shared.rows[0].status).toBe('processing');expect(f.shared.rows[0].result).toBeNull();expect(f.shared.toolCalls).toBe(1);
    await f.transaction(c=>f.bound.completeError(r.event.id,'PRICING_RESOURCE_LIMIT',c));
    await expect(f.restart().admission.admit(f.scope,'new_id',f.runtime)).rejects.toMatchObject({code:'PRICING_ALREADY_EVALUATED'});
  });
  test('combined record cap applies even when capture and envelope separately fit',async()=>{
    const f=await setup({rows:Array.from({length:16},(_,i)=>row(i))}),r=await f.reserve();
    expect(Buffer.byteLength(canonicalStringify(f.capture))).toBeLessThan(MAX_RESULT_BYTES);
    await expect(f.complete(r.event.id)).rejects.toMatchObject({code:'PRICING_RESOURCE_LIMIT'});
    expect(f.shared.rows[0].result).toBeNull();expect(f.shared.toolCalls).toBe(1);
  });
  test('authority changing after envelope construction rejects before completion write',async()=>{
    const f=await setup(),r=await f.reserve(),resolve=f.authorityProvider.resolve.getMockImplementation();let calls=0;
    f.authorityProvider.resolve.mockImplementation(async(...args)=>{
      if(++calls===4){f.h.input.context.comparison.scope.label='Changed at completion boundary';seal(f.h.input);}
      return resolve(...args);
    });
    await expect(f.complete(r.event.id)).rejects.toBeDefined();expect(calls).toBeGreaterThanOrEqual(4);
    expect(f.shared.queries.some(q=>q.text===SQL.finish)).toBe(false);expect(f.shared.rows[0].status).toBe('processing');
  });
  test('strict model projection has no capture, raw price or owner leakage',async()=>{
    const f=await completed(),c=f.client(),ledger=await loadPricingEvidenceLedger({mode:'offline_mock',scope:f.scope,client:c,
      clock:f.deps.clock,eventRepository:f.bound.eventRepository,evidenceService:reader(f)});
    const projection=await ledger.resolve(f.event.result.data.insight_ref);
    expect(JSON.stringify(projection)).not.toMatch(/original_capture|capture_digest|manifest|owner_scope|provider_id|service_id|price_minor|latitude|longitude/);
    expect(Buffer.byteLength(JSON.stringify(projection))).toBeLessThanOrEqual(8000);
    expect(()=>validateToolResult(f.event.result)).toThrow();expect(Object.keys(registry)).toHaveLength(6);
  });
  test('recovered original capture cannot bypass D2 fresh source re-query',async()=>{
    const f=await completed({production:true}),c=f.client();f.captures.clear();f.records.clear();
    const deps={...f.deps,eventRepository:f.bound.eventRepository,sourceCapture:f.bound.sourceCapture};
    const service=createPricingGroundingService(deps),decision={schema_version:'ai-v3-pricing-decision-v1a',status:'pricing_analysis',
      insight_ref:f.event.result.data.insight_ref};
    f.setTime('2026-10-20T00:00:01.000Z');expect((await service.validate(decision,f.scope,c,f.runtime)).result.statistics).toBeNull();
    f.shared.sourceRows[0].price_minor='101';await expect(service.validate(decision,f.scope,c,f.runtime)).rejects.toBeDefined();
    expect(c.query.mock.calls.filter(([q])=>q?.text?.includes('WITH base AS'))).toHaveLength(2);
  });
  test('default storage remains disabled; errors are sanitized',async()=>{
    const f=await setup();expect(()=>createPricingEventRepository({...f.deps,mode:undefined}).bind(f.scope,f.runtime)).toThrow();
    f.shared.overrides.set(SQL.get,async()=>{throw Error('private SQL credential and row');});
    await expect(f.bound.eventRepository.get(uuid(900),f.client())).rejects.toMatchObject({message:'Pricing evidence could not be verified.'});
  });
  test('new adapters import no pool, SDK, HTTP, live runtime or assistant persistence',()=>{
    const root=path.resolve(__dirname,'../../src/ai-v3');
    for(const file of ['schemas/pricing-storage.schema.js','repositories/pricing-event.repository.js','services/pricing-durable-admission.service.js']){
      const s=fs.readFileSync(path.join(root,file),'utf8');
      expect(s).not.toMatch(/require\(['"][^'"]*(?:config\/database|openai|stripe|index\.js|conversation\.service|message\.repository|frontend)/);
      expect(s).not.toMatch(/process\.env|Date\.now|\b(?:fetch|connect|listen|insertAssistant|commitState|saveWorking)\s*\(/);
      expect(s).not.toMatch(/(?:INSERT INTO|UPDATE|DELETE FROM)\s+(?:services|providers|quotes|bookings|payments)\b/);
    }
    expect(storageRecordSchema.safeParse({}).success).toBe(false);
  });
});
