const {randomUUID}=require('node:crypto');
const {fixture,basic,leak,firstText,secondText}=require('./helpers/v3-context-fixtures');

test('RED observed two-turn proposal: combines basic_service with leak_when_off atomically',async()=>{
  const f=fixture(),before=structuredClone(f.state);expect(f.messages.map(m=>m.body)).toEqual([firstText,secondText]);
  const bound=await f.bind(f.proposal());
  expect(bound.task.source_refs.filter(r=>r.field==='needs').map(r=>r.message_id).sort()).toEqual([f.ids.first,f.ids.current].sort());
  const result=await f.validate(bound);
  expect(result.data).toMatchObject({accepted:true,revision:2,invalid_fields:[]});
  expect(result.data.task_state.needs).toEqual([basic,leak]);
  expect(result.data.task_state.problem_description).toBe('Actually, the kitchen faucet only leaks when I turn it off.');
  expect(result.data.task_state.location_ref).toBe(before.location_ref);expect(result.data.task_state.metadata.location).toEqual(before.metadata.location);
  expect(result.data.task_state.metadata.field_status.location_ref).toBe('user_confirmed');expect(f.state).toEqual(before);
});
test('RED trusted validator independently accepts multiple owned per-item references',async()=>{
  const f=fixture(),args=await f.bind(f.proposal());
  args.task.source_refs.push({field:'needs',message_id:f.ids.first,quote:firstText},{field:'needs',message_id:f.ids.current,quote:secondText});
  expect((await f.validate(args)).data.accepted).toBe(true);
});
test('one valid bound reference never authorizes an unrelated unsupported mixed-array item',async()=>{
  const f=fixture(),args=await f.bind(f.proposal());
  args.task.needs.push({id:'unsupported',description:'verified shutoff valve specialist',importance:'preference'});
  expect(args.task.source_refs.filter(r=>r.field==='needs')).toHaveLength(2);
  const result=await f.validate(args);expect(result.data).toMatchObject({accepted:false,revision:1,invalid_fields:['needs']});expect(result.workingState).toBeNull();
});
test.each(['fabricated','paraphrased','hard'])('rejects a mixed supported/unsupported %s item atomically',async kind=>{
  const f=fixture(),proposal=f.proposal();
  proposal.needs.push({id:'extra',importance:kind==='hard'?'hard':'preference',description:kind==='paraphrased'?'repair a shutoff valve':kind==='hard'?leak.description:'licensed specialist'});
  const result=await f.update(proposal);
  expect(result.data).toMatchObject({accepted:false,revision:1,invalid_fields:['needs']});expect(result.workingState).toBeNull();expect(result.data.task_state).toEqual(f.state);
});
test.each(['foreign','future','failed','interrupted','assistant'])('rejects direct trusted needs provenance from %s rows',async kind=>{
  const f=fixture(),args=await f.bind(f.proposal()),bad={...f.messages[1],id:randomUUID(),processing_status:'completed'};
  if(kind==='foreign')bad.conversation_id=randomUUID();if(kind==='future')bad.sequence_no='5';if(kind==='failed'||kind==='interrupted')bad.processing_status=kind;if(kind==='assistant')bad.role='assistant';
  f.messages.push(bad);args.task.source_refs=args.task.source_refs.filter(r=>r.field!=='needs').concat([{field:'needs',message_id:f.ids.first,quote:firstText},{field:'needs',message_id:bad.id,quote:bad.body}]);
  expect((await f.validate(args)).data).toMatchObject({accepted:false,revision:1,invalid_fields:['needs']});
});
test('RED failed message cannot authorize a single replacement need through the trusted validator',async()=>{
  const f=fixture();f.messages[0].processing_status='failed';
  const args=await f.bind(f.proposal());args.task.needs=[{...basic,description:'kitchen faucet'}];
  args.task.problem_description=null;args.task.source_refs=[{field:'needs',message_id:f.ids.first,quote:firstText}];
  expect((await f.validate(args)).data.accepted).toBe(false);
});
test('preserves already authorized hard needs without letting new hard wording self-certify',async()=>{
  const f=fixture();f.state.needs[0].importance='hard';f.state.metadata.field_status.needs='user_confirmed';
  const p=f.proposal();p.needs[0].importance='hard';const result=await f.update(p);
  expect(result.data.accepted).toBe(true);expect(result.data.task_state.needs[0].importance).toBe('hard');
});
test.each(['demote','rewrite'])('does not %s an established hard need using inferred text',async kind=>{
  const f=fixture();f.state.needs[0].importance='hard';f.state.metadata.field_status.needs='user_confirmed';
  const p=f.proposal();if(kind==='demote')p.needs[0].importance='preference';else {p.needs[0].importance='preference';p.needs[0].description='kitchen faucet';}
  expect((await f.update(p)).data).toMatchObject({accepted:false,revision:1,invalid_fields:['needs']});
});
test('legitimate newer per-item correction succeeds alongside an unchanged need from another message',async()=>{
  const f=fixture();f.messages[1].body+=' I prefer a morning visit.';
  f.state.needs.push({id:'schedule_preference',importance:'preference',description:'morning visit'});
  f.state.source_refs.push({field:'needs',message_id:f.ids.current,quote:f.messages[1].body});
  const p=f.proposal();p.needs=[{...basic,description:'kitchen faucet'},f.state.needs[1]];
  // This case changes the service objective itself; retain its acceptance
  // assertions under the approved user-owned replacement contract.
  f.messages[1].structured_content.context={objective_change:{action:'replace',need_id:basic.id,description:'kitchen faucet'}};
  const result=await f.update(p);expect(result.data.accepted).toBe(true);expect(result.data.revision).toBe(2);
  expect(result.data.task_state.needs).toEqual(p.needs);
});
test('new IDs cannot resurrect a preference from before the current needs provenance floor',async()=>{
  const f=fixture(),mid={...f.messages[0],id:randomUUID(),sequence_no:'2',body:'prefer a newer detail'};f.messages.push(mid);
  f.state.needs=[{id:'current',description:mid.body,importance:'preference'}];f.state.source_refs=f.state.source_refs.filter(r=>r.field!=='needs').concat({field:'needs',message_id:mid.id,quote:mid.body});
  const p=f.proposal();p.needs=[f.state.needs[0],{id:'resurrected',description:basic.description,importance:'preference'}];p.problem_description=null;
  expect((await f.update(p)).data.accepted).toBe(false);
});
test('RED unchanged needs retain verifiable older provenance outside the thirteen-message binding window',async()=>{
  const f=fixture();f.messages[1].sequence_no='33';f.ctx.turn.sequence_no='33';
  for(let i=0;i<14;i++)f.messages.push({...f.messages[0],id:randomUUID(),sequence_no:String(4+i),body:'An unrelated message'});
  const result=await f.update(f.proposal());expect(result.data.accepted).toBe(true);expect(result.data.task_state.needs).toEqual([basic,leak]);
});
test('RED unchanged newer need cannot authorize stale replacement of another need',async()=>{
  const f=fixture(),old=f.messages[0],current=f.messages[1];
  const mid={...old,id:randomUUID(),sequence_no:'2',body:'new faucet detail'};f.messages.push(mid);
  f.state.needs=[{id:'a',description:'new faucet detail',importance:'preference'},{id:'b',description:leak.description,importance:'preference'}];
  f.state.source_refs=f.state.source_refs.filter(r=>r.field!=='needs').concat([{field:'needs',message_id:mid.id,quote:mid.body},{field:'needs',message_id:current.id,quote:current.body}]);
  const p=f.proposal();p.problem_description=null;p.needs=[{id:'a',description:basic.description,importance:'preference'},f.state.needs[1]];
  const args=await f.bind(p);args.task.source_refs=args.task.source_refs.filter(r=>r.field!=='needs').concat([{field:'needs',message_id:old.id,quote:old.body},{field:'needs',message_id:current.id,quote:current.body}]);
  expect((await f.validate(args)).data.accepted).toBe(false);
});
test('RED cannot omit a custom need or rename it to evade its provenance floor',async()=>{
  const f=fixture();f.state.needs[0].id='custom_repair';const p=f.proposal();p.needs=[leak];
  expect((await f.update(p)).data.accepted).toBe(false);
});
test('source recency preserves bigint sequence precision',async()=>{
  const f=fixture();f.messages[0].sequence_no='9007199254740992';f.messages[1].sequence_no='9007199254740994';
  const newer={...f.messages[0],id:randomUUID(),sequence_no:'9007199254740993',body:'new faucet detail'};f.messages.push(newer);
  f.state.needs=[{id:'basic_service',description:newer.body,importance:'preference'}];
  f.state.source_refs=f.state.source_refs.filter(r=>r.field!=='needs').concat({field:'needs',message_id:newer.id,quote:newer.body});
  const p=f.proposal();p.needs=[basic];p.problem_description=null;
  const args=await f.bind(p);args.task.source_refs=args.task.source_refs.filter(r=>r.field!=='needs').concat({field:'needs',message_id:f.ids.first,quote:firstText});
  expect((await f.validate(args)).data.accepted).toBe(false);
});
test.each(['duplicate','oversized','extra source key'])('retains strict schema rejection for %s',async kind=>{
  const f=fixture(),p=f.proposal();if(kind==='duplicate')p.needs.push({...leak});if(kind==='oversized')p.needs[1].description='x'.repeat(501);
  if(kind==='extra source key')p.needs[1].message_id=f.ids.current;
  await expect(f.update(p)).rejects.toThrow();
});
