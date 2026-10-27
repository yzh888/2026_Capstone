const { taskStateSchema } = require('../src/ai-v3/schemas/task-state.schema');
const { fixture, basic, firstText, secondText } = require('./helpers/v3-context-fixtures');

// Reproduce the live accepted proposal through the real binder and trusted
// handler. The shared fixture supplies in-memory SELECTs, not PostgreSQL or a
// model client. Location authorization itself is outside this unit's scope.
function activeFixture() {
  const f = fixture();
  f.state.metadata.location_authority = {
    status: 'active', revision: 1, kind: 'service_text',
    source_message_id: f.ids.first, source_sequence_no: 1,
    quotes: [firstText], active_ref: f.state.location_ref,
    target_location_id: f.ids.location, clarification_message_id: null,
  };
  taskStateSchema.parse(f.state);
  return f;
}

function replacementProposal(f, description = 'the kitchen faucet only leaks when I turn it off.') {
  return { ...f.proposal(), problem_description: description,
    needs: [{ ...basic, description }] };
}

test('RED observed live proposal cannot replace the service objective with an additive symptom', async () => {
  const f = activeFixture(), before = structuredClone(f.state);
  expect(f.messages.map(m => m.body)).toEqual([firstText, secondText]);
  const args = await f.bind(replacementProposal(f));
  // The defect is not a missing quote: the binder successfully binds turn 2.
  expect(args.task.source_refs.filter(r => r.field === 'needs')).toEqual([
    { field: 'needs', message_id: f.ids.current, quote: secondText },
  ]);
  const result = await f.validate(args);
  expect(f.state).toEqual(before);
  expect(result.data.accepted).toBe(false);
  expect(result.workingState).toBeNull();
  expect(result.data.task_state).toEqual(before);
});

test('already representable additive refinement preserves both independent owned needs in revision 2', async () => {
  const f = activeFixture(), before = structuredClone(f.state);
  const result = await f.update(f.proposal());
  expect(result.data).toMatchObject({ accepted: true, revision: 2, invalid_fields: [] });
  expect(result.data.task_state.needs).toEqual([basic, f.proposal().needs[1]]);
  expect(result.data.task_state.source_refs.filter(r => r.field === 'needs')).toEqual(
    expect.arrayContaining([
      { field: 'needs', message_id: f.ids.first, quote: firstText },
      { field: 'needs', message_id: f.ids.current, quote: secondText },
    ]),
  );
  expect(result.data.task_state.metadata.location_authority).toEqual(before.metadata.location_authority);
  expect(result.data.task_state.location_ref).toBe(before.location_ref);
  expect(f.state).toEqual(before);
});

test.each([
  ['Actually alone', 'Actually, the kitchen faucet only leaks when I turn it off.'],
  ['exact symptom without a replacement instruction', 'the kitchen faucet only leaks when I turn it off.'],
  ['a quoted observation', 'Observed symptom: "the kitchen faucet only leaks when I turn it off."'],
])('RED %s is not authorization to discard the established service objective', async (_name, text) => {
  const f = activeFixture();
  f.messages[1].body = text;
  const result = await f.update(replacementProposal(f));
  expect(result.data.accepted).toBe(false);
  expect(result.workingState).toBeNull();
});

test('RED preserving the need array cannot hide replacement through problem_description synchronization', async () => {
  const f = activeFixture(), before = structuredClone(f.state);
  const proposal = replacementProposal(f);
  proposal.needs = [{ ...basic }];
  const result = await f.update(proposal);
  expect(f.state).toEqual(before);
  // Safe rejection or an additive repair is acceptable; losing the original
  // independent objective through the fallback is not.
  if (result.data.accepted) {
    expect(result.data.task_state.needs).toContainEqual(basic);
    expect(result.data.task_state.needs.some(n => n.id !== basic.id && n.description === proposal.problem_description)).toBe(true);
  } else {
    expect(result.workingState).toBeNull();
    expect(result.data.task_state).toEqual(before);
  }
});

test('existing explicit service-objective correction remains possible, rather than permanently locking basic_service', async () => {
  const f = activeFixture(), description = 'install a new kitchen tap';
  f.messages[1].body = 'I no longer need to repair a kitchen faucet. Replace that service objective with install a new kitchen tap.';
  // The approved contract requires this explicit user-owned confirmation in
  // addition to the exact wording. Preserve the original acceptance assertions.
  f.messages[1].structured_content.context = { objective_change: { action: 'replace', need_id: basic.id, description } };
  const result = await f.update(replacementProposal(f, description));
  expect(result.data).toMatchObject({ accepted: true, revision: 2, invalid_fields: [] });
  expect(result.data.task_state.needs).toEqual([{ ...basic, description }]);
  expect(result.data.task_state.source_refs.filter(r => r.field === 'needs')).toEqual([
    { field: 'needs', message_id: f.ids.current, quote: f.messages[1].body },
  ]);
  expect(result.data.task_state.metadata.location_authority).toEqual(f.state.metadata.location_authority);
});

test('RED an ambiguous different objective must not silently become authorized replacement', async () => {
  const f = activeFixture();
  f.messages[1].body = 'Actually, kitchen tap installation.';
  const result = await f.update(replacementProposal(f, 'kitchen tap installation'));
  expect(result.data.accepted).toBe(false);
  expect(result.workingState).toBeNull();
});
