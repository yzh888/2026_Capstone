'use strict';
const {setup}=require('./d3a-fixture');
const {clone,uuid,seal}=require('./helpers');
const {SQL}=require('../../src/ai-v3/repositories/pricing-event.repository');
const {createPricingDurableAdmission}=require('../../src/ai-v3/services/pricing-durable-admission.service');
const {createToolEventRepository}=require('../../src/ai-v3/repositories/tool-event.repository');

describe('D3-A SQL-backed admission policy through shared transactional mock',()=>{
  test('reservation/count commit completes before admission returns; no source is acquired',async()=>{
    const f=await setup(),out=await f.reserve();
    expect(out.kind).toBe('admitted');expect(out.event.status).toBe('processing');expect(f.shared.toolCalls).toBe(1);
    expect(f.shared.commits).toBe(1);expect(f.shared.rows).toHaveLength(1);
    expect(f.shared.queries.filter(q=>q.text===SQL.reserve)).toHaveLength(1);
    expect(SQL.reserve).toContain('WITH counted AS (UPDATE ai_messages');expect(SQL.reserve).toContain('INSERT INTO ai_tool_events');
    expect(f.shared.queries.some(q=>q.text.includes('WITH base AS'))).toBe(false);
  });
  test('new independent coordinator cannot reacquire after a crashed processing reservation',async()=>{
    const f=await setup(),first=await f.reserve('original'),snapshot=JSON.stringify(f.shared.rows);
    const next=f.restart();await expect(next.admission.admit(f.scope,'new_id',f.runtime)).rejects.toMatchObject({code:'PRICING_ALREADY_EVALUATED'});
    await expect(next.admission.admit(f.scope,'original',f.runtime)).rejects.toMatchObject({code:'TOOL_CALL_IN_PROGRESS'});
    expect(JSON.stringify(f.shared.rows)).toBe(snapshot);expect(f.shared.toolCalls).toBe(1);expect(first.event.result).toBeNull();
  });
  test.each(['failed','interrupted','recovered_interrupted'])('%s committed attempt replays but never permits a new call ID',async kind=>{
    const f=await setup(),first=await f.reserve('original');
    if(kind==='recovered_interrupted')await createToolEventRepository().interruptProcessing(f.client(),f.scope.conversation_id);
    else await f.transaction(c=>f.bound.completeError(first.event.id,kind==='failed'?'PRICING_SOURCE_UNAVAILABLE':'PRICING_INTERRUPTED',c));
    const snapshot=JSON.stringify(f.shared.rows),next=f.restart(),replay=await next.admission.admit(f.scope,'original',f.runtime);
    expect(replay.kind).toBe('replay');expect(replay.event.result).toBeNull();
    await expect(next.admission.admit(f.scope,'replacement',f.runtime)).rejects.toMatchObject({code:'PRICING_ALREADY_EVALUATED'});
    expect(JSON.stringify(f.shared.rows)).toBe(snapshot);expect(f.shared.toolCalls).toBe(1);
  });
  test('r2 completed same-call replay preserves exact original result and expiry after restart',async()=>{
    const f=await setup(),first=await f.reserve('original'),event=await f.complete(first.event.id);
    f.captures.clear();f.records.clear();f.setTime('2026-10-20T00:00:01.000Z');
    const replay=await f.restart().admission.admit(f.scope,'original',f.runtime);
    expect(replay.kind).toBe('replay');expect(replay.event.result).toEqual(event.result);expect(f.shared.toolCalls).toBe(1);
    expect(replay.event.result.expires_at).toBe(event.result.expires_at);
    await expect(f.restart().admission.admit(f.scope,'new_id',f.runtime)).rejects.toMatchObject({code:'PRICING_ALREADY_EVALUATED'});
  });
  test.each(['arguments','revision','tool','version'])('reused call ID with changed %s is a conflict',async field=>{
    const f=await setup();await f.reserve('same_id');let scope=f.scope;
    if(field==='arguments'){f.h.input.context.comparison.scope.label='changed';seal(f.h.input);}
    if(field==='revision'){f.owned.state.metadata.revision=2;scope={...scope,task_revision:2};}
    if(field==='tool')f.shared.rows[0].tool_name='get_service_categories';
    if(field==='version')f.shared.rows[0].tool_version='different-pricing-version';
    await expect(f.restart().admission.admit(scope,'same_id',f.runtime)).rejects.toMatchObject({code:'TOOL_CALL_CONFLICT'});
    expect(f.shared.toolCalls).toBe(1);
  });
  test('attempt identity spans exact tool versions and failed records',async()=>{
    const f=await setup(),first=await f.reserve('first');await f.transaction(c=>f.bound.completeError(first.event.id,'PRICING_SOURCE_INVALID',c));
    f.shared.rows[0].tool_version='previous-pricing-version';
    await expect(f.restart().admission.admit(f.scope,'second',f.runtime)).rejects.toMatchObject({code:'PRICING_ALREADY_EVALUATED'});
    expect(SQL.attempt).not.toContain('tool_version=');expect(SQL.attempt).not.toContain("status='");
  });
  test('two simultaneous independent coordinators admit only one unchanged context',async()=>{
    const f=await setup(),a=f.restart().admission,b=f.restart().admission;
    const results=await Promise.allSettled([a.admit(f.scope,'a',f.runtime),b.admit(f.scope,'b',f.runtime)]);
    expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);
    expect(results.find(r=>r.status==='rejected').reason.code).toBe('PRICING_ALREADY_EVALUATED');
    expect(f.shared.rows).toHaveLength(1);expect(f.shared.toolCalls).toBe(1);
  });
  test.each(['reserve','commit'])('atomic mock %s failure leaves no partial event or count',async at=>{
    const f=await setup();f.shared[at==='reserve'?'failReserve':'failCommit']=true;
    await expect(f.reserve()).rejects.toBeDefined();expect(f.shared.rows).toHaveLength(0);expect(f.shared.toolCalls).toBe(0);
    expect(f.shared.commits).toBe(0);
  });
  test('shared 20-call limit includes non-Pricing tools',async()=>{
    const f=await setup();f.shared.toolCalls=20;
    await expect(f.reserve()).rejects.toMatchObject({code:'TOOL_CALL_LIMIT'});expect(f.shared.rows).toHaveLength(0);
  });
  test('genuine new revision/context may reserve once while keeping the shared count',async()=>{
    const f=await setup();await f.reserve('first');f.owned.state.metadata.revision=2;
    f.h.input.context.comparison.scope.label='new current comparison';seal(f.h.input);
    const scope={...f.scope,task_revision:2};expect((await f.restart().admission.admit(scope,'second',f.runtime)).kind).toBe('admitted');
    expect(f.shared.toolCalls).toBe(2);expect(f.shared.rows).toHaveLength(2);
  });
  test('wrong owner and historical turn cannot reserve or inspect captures',async()=>{
    const f=await setup();await expect(f.admission.admit({...f.scope,user_id:uuid(999)},'wrong',f.runtime)).rejects.toBeDefined();
    f.owned.turn.processing_status='completed';await expect(f.reserve()).rejects.toBeDefined();expect(f.shared.rows).toHaveLength(0);
  });
  test('cancellation before admission makes no SQL reservation',async()=>{
    const f=await setup(),abort=new AbortController();abort.abort();
    await expect(f.admission.admit(f.scope,'cancelled',{...f.runtime,signal:abort.signal})).rejects.toMatchObject({code:'PRICING_TIMEOUT'});
    expect(f.shared.rows).toHaveLength(0);expect(f.transaction).not.toHaveBeenCalled();
  });
  test('uncertain commit after cancellation retains the attempt and grants no new acquisition',async()=>{
    const f=await setup(),abort=new AbortController(),runtime={...f.runtime,signal:abort.signal};
    f.shared.afterCommit=()=>abort.abort();await expect(f.admission.admit(f.scope,'uncertain',runtime)).rejects.toMatchObject({code:'PRICING_TIMEOUT'});
    expect(f.shared.rows).toHaveLength(1);expect(f.shared.toolCalls).toBe(1);f.shared.afterCommit=null;
    await expect(f.restart().admission.admit(f.scope,'retry',f.runtime)).rejects.toMatchObject({code:'PRICING_ALREADY_EVALUATED'});
  });
  test('commit crossing the earlier turn deadline grants no acquisition despite persisted marker',async()=>{
    const f=await setup();f.owned.turn.execution_metadata.deadline_at='2026-10-20T00:00:01.000Z';
    f.shared.afterCommit=()=>f.setTime('2026-10-20T00:00:01.000Z');
    await expect(f.reserve()).rejects.toMatchObject({code:'PRICING_TIMEOUT'});
    expect(f.shared.rows).toHaveLength(1);expect(f.shared.toolCalls).toBe(1);
  });
  test('cancelled capture completion never returns valid evidence or resets reservation',async()=>{
    const f=await setup(),r=await f.reserve(),abort=new AbortController();abort.abort();
    const bound=f.repository.bind(f.scope,{...f.runtime,signal:abort.signal});
    await expect(f.transaction(c=>bound.completeSuccess(r.event.id,f.capture,c))).rejects.toMatchObject({code:'PRICING_TIMEOUT'});
    expect(f.shared.rows[0].status).toBe('processing');expect(f.shared.toolCalls).toBe(1);
  });
  test('unknown error fields/codes cannot persist private error payloads',async()=>{
    const f=await setup(),r=await f.reserve();
    await expect(f.transaction(c=>f.bound.completeError(r.event.id,'secret SQL text',c))).rejects.toBeDefined();
    expect(f.shared.rows[0].result).toBeNull();
  });
  test('default durable coordinator and model scope assertions stay disabled/rejected',async()=>{
    const f=await setup();await expect(createPricingDurableAdmission().admit(f.scope,'none',f.runtime)).rejects.toMatchObject({code:'PRICING_EVIDENCE_DISABLED'});
    await expect(f.admission.admit({...f.scope,policy:'client assertion'},'fake',f.runtime)).rejects.toBeDefined();
    expect(f.shared.rows).toHaveLength(0);
  });
  test('direct reservation adapter rejects unknown trusted fields before SQL',async()=>{
    const f=await setup();await expect(f.transaction(c=>f.bound.admissionStore.reserveAndCount({owner_scope:f.scope,
      call_id:'bad',tool_name:'get_market_price_insights',tool_version:'ai-pricing-v1a-tools-v1',
      arguments:{task_revision:1,analysis_context_hash:f.h.input.context.context_hash},customer_quote:'forbidden'},c))).rejects.toBeDefined();
    expect(f.shared.queries.some(q=>q.text===SQL.reserve)).toBe(false);expect(f.shared.toolCalls).toBe(0);
  });
});
