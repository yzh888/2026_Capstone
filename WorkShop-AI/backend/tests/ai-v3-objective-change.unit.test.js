const { fixture, basic } = require('./helpers/v3-context-fixtures');
const { inputContextSchema } = require('../src/ai-v3/schemas/api.schemas');
const { modelToolArgumentSchemas } = require('../src/ai-v3/schemas/tool-arguments.schemas');
const description = 'install a new kitchen tap';
function setup() {
  const f = fixture();
  f.messages[1].body = 'Replace my current objective with ' + description;
  f.messages[1].structured_content.context = { objective_change: { action: 'replace', need_id: basic.id, description } };
  const proposal = { ...f.proposal(), problem_description: description, needs: [{ ...basic, description }] };
  return { f, proposal };
}
test('optional user operation parses; cancellation and unknown operation fields do not', () => {
  expect(inputContextSchema.safeParse({}).success).toBe(true);
  expect(inputContextSchema.safeParse(setup().f.messages[1].structured_content.context).success).toBe(true);
  for (const operation of [{ action: 'cancel', need_id: basic.id }, { action: 'replace', need_id: basic.id, description, authorized: true },
    { action: 'replace', need_id: basic.id, description: 'x'.repeat(501) }]) {
    expect(inputContextSchema.safeParse({ objective_change: operation }).success).toBe(false);
  }
});
test('a model cannot author the user-owned context operation in its strict tool proposal', () => {
  const { f, proposal } = setup();
  expect(modelToolArgumentSchemas.update_task_state.safeParse({ task: { ...proposal, objective_change: f.messages[1].structured_content.context.objective_change } }).success).toBe(false);
});
test.each(['missing', 'past message only', 'generic yes'])('%s grants no objective replacement permission', async kind => {
  const { f, proposal } = setup();
  if (kind === 'past message only') f.messages[0].structured_content.context = f.messages[1].structured_content.context;
  f.messages[1].structured_content.context = null;
  if (kind === 'generic yes') f.messages[1].body = 'Yes';
  const result = await f.update(proposal);
  expect(result.data.accepted).toBe(false); expect(result.workingState).toBeNull();
  expect(result.data.task_state).toEqual(f.state);
});
test.each(['foreign', 'failed', 'future'])('a user operation cannot bypass %s source eligibility', async kind => {
  const { f, proposal } = setup();
  if (kind === 'foreign') f.messages[1].conversation_id = f.ids.owner;
  if (kind === 'failed') f.messages[1].processing_status = 'failed';
  if (kind === 'future') { f.ctx.turn = { ...f.messages[1] }; f.messages[1].sequence_no = '5'; }
  const result = await f.update(proposal);
  expect(result.data.accepted).toBe(false); expect(result.workingState).toBeNull();
});
test.each(['wrong target', 'unsupported wording', 'hard objective'])('rejects %s without changing state', async kind => {
  const { f, proposal } = setup(), before = structuredClone(f.state);
  if (kind === 'wrong target') f.messages[1].structured_content.context.objective_change.need_id = 'another_need';
  if (kind === 'unsupported wording') f.messages[1].body = 'Yes';
  if (kind === 'hard objective') { f.state.needs[0].importance = 'hard'; before.needs[0].importance = 'hard'; }
  await expect(f.update(proposal)).rejects.toMatchObject({ code: 'INVALID_AI_INPUT' });
  expect(f.state).toEqual(before);
});
test('an authorized replacement cannot substitute a different model-selected objective', async () => {
  const { f, proposal } = setup(); proposal.needs[0].description = 'kitchen tap';
  const result = await f.update(proposal);
  expect(result.data.accepted).toBe(false); expect(result.workingState).toBeNull();
});
test('ordinary preferences remain editable without objective-change permission', async () => {
  const f = fixture();
  f.state.needs.push({ id: 'detail', description: 'repair', importance: 'preference' });
  const proposal = f.proposal(); proposal.needs = [{ ...basic }, { id: 'detail', description: 'kitchen faucet', importance: 'preference' }];
  const result = await f.update(proposal);
  expect(result.data).toMatchObject({ accepted: true, revision: 2 });
  expect(result.data.task_state.needs).toEqual(proposal.needs);
});
