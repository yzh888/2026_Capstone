'use strict';

const {fixture:ownedFixture}=require('./v3-pricing-fixture');
const {fixture:evidenceFixture}=require('./d1-fixture');
const {clone,uuid}=require('./helpers');
const {digest}=require('../../src/pricing/primitives');
const {createPricingAdmission}=require('../../src/ai-v3/services/pricing-admission.service');

function fixture(){
  const owned=ownedFixture(),scope={...owned.owner,task_revision:1};
  const db={rows:[],toolCalls:0,active:true,contextHash:owned.input.context.context_hash,revision:1,
    deadline_at:'2026-10-20T01:00:00.000Z',failReservation:false};
  let queue=Promise.resolve(),locked=false;
  const store={
    withLockedTurn:jest.fn(async(s,client,work)=>{
      const previous=queue;let release;queue=new Promise(resolve=>{release=resolve;});await previous;
      try{
        if(!db.active||s.user_id!==scope.user_id||s.conversation_id!==scope.conversation_id||s.turn_id!==scope.turn_id
          ||s.task_revision!==db.revision)throw new Error('Owned active turn required.');
        locked=true;return await work({owner_scope:clone(s),analysis_context_hash:db.contextHash,tool_calls:db.toolCalls,deadline_at:db.deadline_at});
      }finally{locked=false;release();}
    }),
    findCall:jest.fn(async(s,id)=>{expect(locked).toBe(true);return db.rows.find(r=>r.conversation_id===s.conversation_id&&r.turn_id===s.turn_id&&r.call_id===id)||null;}),
    findPricingAttempt:jest.fn(async(s,hash)=>{
      expect(locked).toBe(true);return db.rows.find(r=>r.conversation_id===s.conversation_id&&r.turn_id===s.turn_id
        &&r.task_revision===s.task_revision&&r.tool_name==='get_market_price_insights'&&r.arguments.analysis_context_hash===hash)||null;
    }),
    reserveAndCount:jest.fn(async(input)=>{
      expect(locked).toBe(true);if(db.failReservation)throw Error('Simulated atomic transaction failure.');
      const event={id:uuid(10001+db.rows.length),conversation_id:input.owner_scope.conversation_id,turn_id:input.owner_scope.turn_id,
        call_id:input.call_id,tool_name:input.tool_name,tool_version:input.tool_version,task_revision:input.owner_scope.task_revision,
        arguments:clone(input.arguments),status:'processing',result:null};
      db.rows.push(event);db.toolCalls++;return clone(event);
    }),
  };
  const options={mode:'offline_mock',store,clock:owned.clock};
  return {owned,scope,db,store,options,make:()=>createPricingAdmission(options),client:owned.client};
}
describe('D1: durable admission policy through a shared transactional store mock',()=>{
  test('processing reservation and total-call count precede any source acquisition',async()=>{
    const f=fixture(),coordinator=f.make(),result=await coordinator.admit(f.scope,'call_1',f.client);
    expect(result.kind).toBe('admitted');expect(result.event.status).toBe('processing');expect(f.db.toolCalls).toBe(1);
    expect(result.event.arguments).toEqual({task_revision:1,analysis_context_hash:f.db.contextHash});
    expect(f.store.reserveAndCount).toHaveBeenCalledTimes(1);expect(f.owned.pricingService.analyze).not.toHaveBeenCalled();
  });
  test('restart of coordinator does not reset processing-attempt memory',async()=>{
    const f=fixture();await f.make().admit(f.scope,'before_crash',f.client);
    const restarted=f.make();await expect(restarted.admit(f.scope,'new_id',f.client)).rejects.toMatchObject({code:'PRICING_ALREADY_EVALUATED'});
    await expect(restarted.admit(f.scope,'before_crash',f.client)).rejects.toMatchObject({code:'TOOL_CALL_IN_PROGRESS'});
    expect(f.db.rows).toHaveLength(1);expect(f.db.toolCalls).toBe(1);
  });
  test.each(['failed','interrupted'])('%s attempts replay but never reacquire under a new ID',async status=>{
    const f=fixture();await f.make().admit(f.scope,'original',f.client);f.db.rows[0].status=status;
    const restarted=f.make(),replay=await restarted.admit(f.scope,'original',f.client);
    expect(replay.kind).toBe('replay');expect(replay.event.status).toBe(status);
    await expect(restarted.admit(f.scope,'replacement',f.client)).rejects.toMatchObject({code:'PRICING_ALREADY_EVALUATED'});
    expect(f.db.toolCalls).toBe(1);
  });
  test('completed original call replays without changing original expiry',async()=>{
    const f=fixture(),evidence=await evidenceFixture();const envelope=await evidence.complete();
    f.db.contextHash=envelope.evidence[0].analysis_context_hash;await f.make().admit(f.scope,'d1_call',f.client);
    f.db.rows[0].status='completed';f.db.rows[0].result=envelope;
    const out=await f.make().admit(f.scope,'d1_call',f.client);
    expect(out.kind).toBe('replay');expect(out.event.result.expires_at).toBe(envelope.expires_at);expect(f.db.toolCalls).toBe(1);
  });
  test.each(['missing_result','event','owner','context','failed_with_result'])('replay rejects inconsistent %s binding',async field=>{
    const f=fixture(),evidence=await evidenceFixture(),envelope=await evidence.complete();
    f.db.contextHash=envelope.evidence[0].analysis_context_hash;await f.make().admit(f.scope,'d1_call',f.client);
    const event=f.db.rows[0];event.status='completed';event.result=envelope;
    if(field==='missing_result')event.result=null;
    if(field==='event')event.id=uuid(99001);
    if(field==='owner')envelope.evidence[0].owner_scope.user_id=uuid(99002);
    if(field==='context'){f.db.contextHash=digest('foreign-context');event.arguments.analysis_context_hash=f.db.contextHash;}
    if(field==='failed_with_result')event.status='failed';
    await expect(f.make().admit(f.scope,'d1_call',f.client)).rejects.toMatchObject({code:'PRICING_EVENT_MISMATCH'});
    expect(f.db.toolCalls).toBe(1);
  });
  test.each(['context','revision','tool'])('same call ID with changed %s conflicts',async field=>{
    const f=fixture();await f.make().admit(f.scope,'same_id',f.client);f.db.rows[0].status='interrupted';
    let scope=f.scope;
    if(field==='context')f.db.contextHash=digest('changed');
    if(field==='revision'){f.db.revision=2;scope={...scope,task_revision:2};}
    if(field==='tool')f.db.rows[0].tool_name='get_service_categories';
    await expect(f.make().admit(scope,'same_id',f.client)).rejects.toMatchObject({code:'TOOL_CALL_CONFLICT'});
  });
  test('parallel fresh coordinators cannot reserve two calls for one context',async()=>{
    const f=fixture(),result=await Promise.allSettled([f.make().admit(f.scope,'left',f.client),f.make().admit(f.scope,'right',f.client)]);
    expect(result.filter(r=>r.status==='fulfilled')).toHaveLength(1);
    expect(result.find(r=>r.status==='rejected').reason.code).toBe('PRICING_ALREADY_EVALUATED');
    expect(f.db.rows).toHaveLength(1);expect(f.db.toolCalls).toBe(1);
  });
  test('overall 20-call budget includes other tools and is never lowered',async()=>{
    const f=fixture();f.db.toolCalls=20;await expect(f.make().admit(f.scope,'pricing',f.client)).rejects.toMatchObject({code:'TOOL_CALL_LIMIT'});
    expect(f.db.rows).toHaveLength(0);expect(f.store.reserveAndCount).not.toHaveBeenCalled();
  });
  test('reservation/count failure leaves neither a partial row nor an acquisition',async()=>{
    const f=fixture();f.db.failReservation=true;await expect(f.make().admit(f.scope,'failed_transaction',f.client)).rejects.toThrow();
    expect(f.db.rows).toHaveLength(0);expect(f.db.toolCalls).toBe(0);expect(f.owned.pricingService.analyze).not.toHaveBeenCalled();
  });
  test('genuine new revision/context can reserve once within the existing bound',async()=>{
    const f=fixture();await f.make().admit(f.scope,'first',f.client);f.db.revision=2;f.db.contextHash=digest('new-context');
    expect((await f.make().admit({...f.scope,task_revision:2},'next',f.client)).kind).toBe('admitted');expect(f.db.toolCalls).toBe(2);
  });
  test('wrong owner and expired turn cannot reserve',async()=>{
    const f=fixture();await expect(f.make().admit({...f.scope,user_id:uuid(999)},'wrong_owner',f.client)).rejects.toThrow();
    f.db.deadline_at='2026-10-20T00:00:00.000Z';await expect(f.make().admit(f.scope,'late',f.client)).rejects.toMatchObject({code:'PRICING_TIMEOUT'});
    expect(f.db.rows).toHaveLength(0);
  });
  test('offline coordinator is default-disabled and cannot accept model authority fields',async()=>{
    const f=fixture(),disabled=createPricingAdmission({...f.options,mode:undefined});
    await expect(disabled.admit(f.scope,'not_enabled',f.client)).rejects.toMatchObject({code:'PRICING_EVIDENCE_DISABLED'});
    await expect(f.make().admit({...f.scope,policy:'client_claim'},'forged',f.client)).rejects.toThrow();
    expect(f.store.withLockedTurn).not.toHaveBeenCalled();
  });
});
