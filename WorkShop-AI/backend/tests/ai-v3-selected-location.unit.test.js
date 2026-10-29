const { randomUUID } = require('node:crypto');
const { initialTaskState } = require('../src/ai-v3/orchestration/conversation-state');
const { prepareLocationAuthority, hasActiveLocationAuthority, language } = require('../src/ai-v3/services/location-authority.service');
const { createLocationService, normalizePlaceLabel } = require('../src/ai-v3/services/location.service');
const { bindModelTask } = require('../src/ai-v3/tools/bind-model-task');
const { updateTaskState } = require('../src/ai-v3/tools/update-task-state');
const { modelToolArgumentSchemas, toolArgumentSchemas } = require('../src/ai-v3/schemas/tool-arguments.schemas');
const { createReasoningLoop } = require('../src/ai-v3/orchestration/reasoning-loop');
const { getAiV3RuntimeConfig } = require('../src/ai-v3/config/env');
const { modelTaskView } = require('../src/ai-v3/llm/model-task-view');
const { AppError } = require('../src/utils/app-error');
const { taskFields } = require('../src/ai-v3/schemas/task-state.schema');

// Regression cases for "location already selected, assistant still asks for it".
const kadikoy = randomUUID();
const places = [{ id: kadikoy, city: 'Istanbul', district: 'Kadıköy', country_code: 'TR' }];
const catalogFor = rows => ({
  matchingPlaceLabel: async label => rows.filter(p => [p.city, p.district].filter(Boolean).map(normalizePlaceLabel).includes(label)),
  publicPlaceMentionExists: async body => rows.some(p => [p.city, p.district].filter(Boolean)
    .some(label => ` ${normalizePlaceLabel(body)} `.includes(` ${normalizePlaceLabel(label)} `))),
  activeCategories: async () => [],
});
const catalog = catalogFor(places);
const point = label => ({ latitude: -33.8150, longitude: 151.0011, label, precision: 'area_centre' });
const parramatta = point('Parramatta, Darcy Street, Sydney NSW 2150');
const burwood = { latitude: -33.8774, longitude: 151.1037, label: 'Burwood, Sydney NSW 2134', precision: 'area_centre' };
const sinkText = 'I need a plumber to fix my leaking kitchen sink';
const burwoodText = 'I need a plumber in Burwood. My kitchen tap leaks.';
const locationService = createLocationService({ secret: Buffer.alloc(32, 7) });

function turnOf(body, location = null, sequence = 1) {
  return { id: randomUUID(), sequence_no: String(sequence), body, role: 'user', processing_status: 'processing',
    structured_content: { context: location ? { location } : null } };
}
const prepare = (state, turn, rows = places) => prepareLocationAuthority(state, turn,
  { catalog: catalogFor(rows), client: { query: async () => ({ rows: [] }) }, conversationId: 'c1' });
const kindOf = async (text, location, rows = places) => (await prepare(initialTaskState(), turnOf(text, location), rows)).state.metadata.location_authority.kind;

// The real binder + trusted update over an in-memory copy of this turn.
// `history` holds earlier completed user turns of the same conversation.
function trustedContext(state, turn, conversationId, history = []) {
  const rows = [turn, ...history];
  return { scope: { user_id: 'u1', conversation_id: conversationId, turn_id: turn.id, task_revision: state.metadata.revision },
    state, turn, catalog, ledger: { results: [] }, locationService, checkDeadline: () => {}, fail: code => { throw new AppError(409, code, code); },
    client: { query: async (sql, params) => ({ rows: !/FROM ai_messages/.test(sql) ? []
      : rows.filter(row => /LIMIT 13/.test(sql) || params[1] === row.id || (Array.isArray(params[1]) && params[1].includes(row.id))).map(row => structuredClone(row)) }) } };
}
async function trustedUpdate(state, turn, input, conversationId = randomUUID(), history = []) {
  const ctx = trustedContext(state, turn, conversationId, history);
  const proposal = modelToolArgumentSchemas.update_task_state.parse(input).task;
  return updateTaskState(toolArgumentSchemas.update_task_state.parse(await bindModelTask(proposal, ctx)), ctx);
}
function currentFormInput(state) {
  const { location_ref, source_refs, metadata, ...semantic } = state;
  return { task: { ...semantic, location_selection: 'current_form' } };
}

describe('"to + job verb" is not a destination', () => {
  test.each([sinkText, 'Please send a plumber to fix my sink', 'We want someone to repair the tap', 'I need an electrician to install a light',
    'I need a plumber to unblock my drain', 'I need someone to unclog the sink', 'Please arrange a plumber to fix my sink',
    'Please schedule a plumber to fix my sink', 'Can you arrange a plumber to fix my sink?'])('%s', async text => {
    const parsed = language(text);
    expect(parsed.destinations).toEqual([]);
    expect(parsed.uncertain).toBe(false);
    expect(await kindOf(text, parramatta)).toBe('structured');
  });
  test('real "to + place" and a place after the job description are still destinations', () => {
    expect(language('Please send a plumber to Kadıköy').destinations).toEqual([['kadikoy']]);
    expect(language('I need a plumber to Kadıköy').destinations).toEqual([['kadikoy']]);
    expect(language(`${sinkText} in Kadıköy`).destinations).toEqual([['kadikoy']]);
    expect(language('Please schedule a plumber to fix my sink in Kadıköy').destinations).toEqual([['kadikoy']]);
    expect(language('I need someone to unclog the sink in Kadıköy').destinations).toEqual([['kadikoy']]);
  });
});

describe('selected form location', () => {
  test('selected point + original "to fix" sentence is staged as the structured form location', async () => {
    const result = await prepare(initialTaskState(), turnOf(sinkText, parramatta));
    expect(result.state.metadata.location_authority).toMatchObject({ status: 'pending', kind: 'structured', target_location_id: null });
  });
  test('selected point + "I need a plumber in Burwood" agrees with the form even when Burwood is not in the catalogue', async () => {
    expect(await kindOf(burwoodText, burwood)).toBe('structured');
    expect(await kindOf('I need a plumber in St Ives', point('St Ives, Sydney NSW 2075'))).toBe('structured');
  });
  test('an ambiguous catalogue name never picks the first row; the user point stays the selection', async () => {
    const two = [{ id: randomUUID(), city: 'Sydney', district: 'Burwood', country_code: 'AU' },
      { id: randomUUID(), city: 'Melbourne', district: 'Burwood', country_code: 'AU' }];
    const result = await prepare(initialTaskState(), turnOf(burwoodText, burwood), two);
    expect(result.state.metadata.location_authority).toMatchObject({ kind: 'structured', target_location_id: null });
  });
  test.each([
    ['Parramatta, Kadikoy Street, Sydney NSW 2150', places],
    ['Parramatta, Kadikoy Street, Sydney NSW 2150', []],
    ['Kadikoy Street, Parramatta NSW 2150', []],
    ['12 Kadikoy St, Parramatta NSW 2150', []],
    ['Kadikoy St 2150, Parramatta', []],
    ['Kadikoy Rd 2150, Parramatta', places],
    ['Kadikoy Ave NSW 2150, Parramatta', []],
  ])('a street name in the label is not place evidence: %s', async (label, rows) => {
    expect(await kindOf('I need a plumber in Kadikoy', point(label), rows)).toBe('conflict');
  });
  test.each([
    ['I need a plumber in Burwood', 'Burwood NSW 2134'],
    ['I need a plumber in Sydney', 'Burwood, Sydney NSW 2134'],
    ['I need a plumber in Parramatta', 'Parramatta 2150, Sydney'],
  ])('a normal suburb label with a state and postcode still agrees: %s / %s', async (text, label) => {
    expect(await kindOf(text, point(label))).toBe('structured');
  });
  test('Burwood text without a form location still needs clarification', async () => {
    const result = await prepare(initialTaskState(), turnOf(burwoodText));
    expect(result.state.metadata.location_authority.kind).toBe('conflict');
    expect(result.state.metadata.field_status.location_ref).toBe('unknown');
  });
  test('no location at all stages nothing, so the normal location question applies', async () => {
    const result = await prepare(initialTaskState(), turnOf(sinkText));
    expect(result.changed).toBe(false);
    expect(result.state.metadata.location_authority.status).toBe('unconfirmed');
  });
  test('text place and form place that really differ still conflict', async () => {
    expect(await kindOf('I need a plumber in Kadıköy. My kitchen tap leaks.', burwood)).toBe('conflict');
  });
});

describe('confirmed form location over later turns', () => {
  async function confirmed() {
    const turn = turnOf(sinkText, parramatta);
    const staged = (await prepare(initialTaskState(), turn)).state;
    return { turn, result: await trustedUpdate(staged, turn, currentFormInput(staged)) };
  }
  test('the trusted update confirms the staged form point and bumps revisions', async () => {
    const { turn, result } = await confirmed();
    expect(result.data.accepted).toBe(true);
    const state = result.data.task_state;
    expect(state.metadata.revision).toBe(1);
    expect(state.metadata.field_status.location_ref).toBe('user_confirmed');
    expect(state.metadata.location).toMatchObject({ source: 'user_selected_coordinates', latitude: parramatta.latitude, longitude: parramatta.longitude });
    expect(state.metadata.location_authority).toMatchObject({ status: 'active', kind: 'structured', source_message_id: turn.id, revision: 1 });
    expect(state.source_refs).toContainEqual({ field: 'location_ref', message_id: turn.id, quote: sinkText });
    expect(hasActiveLocationAuthority(state)).toBe(true);
  });
  test('next turn without re-sending the location keeps it', async () => {
    const { result } = await confirmed();
    const before = result.data.task_state;
    expect(await prepare(before, turnOf('My kitchen tap leaks.', null, 3))).toEqual({ state: before, changed: false, revoke: false });
  });
  test('re-sending the same selection is a no-op, choosing a new one revokes and re-stages', async () => {
    const { result } = await confirmed();
    const before = result.data.task_state;
    expect(await prepare(before, turnOf('My kitchen tap leaks.', parramatta, 3))).toEqual({ state: before, changed: false, revoke: false });
    const moved = await prepare(before, turnOf('My kitchen tap leaks.', burwood, 3));
    expect(moved.revoke).toBe(true);
    expect(moved.state.metadata.location_authority).toMatchObject({ status: 'pending', kind: 'structured', revision: 2 });
    expect(moved.state.metadata.field_status.location_ref).toBe('unknown');
  });
  test('the staged proof only binds on its own turn, not a later replayed or different turn', async () => {
    const turn = turnOf(sinkText, parramatta);
    const staged = (await prepare(initialTaskState(), turn)).state;
    const result = await trustedUpdate(staged, turnOf(sinkText, parramatta, 3), currentFormInput(staged));
    expect(result.data.accepted).toBe(false);
    expect(result.data.task_state.metadata.field_status.location_ref).toBe('unknown');
  });
});

describe('reasoning loop confirms a staged form location without the model', () => {
  const ask = { status: 'clarification', clarification: { question: 'Which city or district is this service needed in?', missing_fields: ['location_ref'], options: [] }, recommendations: [] };
  const done = { status: 'unavailable', clarification: null, recommendations: [] };
  const text = decision => ({ status: 'completed', output: [{ type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: JSON.stringify(decision) }] }] });
  async function harness({ body = sinkText, location = parramatta, failDispatch = false, turn = turnOf(body, location),
    start = initialTaskState(), history = [], conversationId = randomUUID(), rejectFields = null } = {}) {
    let state = (await prepare(start, turn)).state;
    const client = { createResponse: jest.fn() }, events = [];
    const dispatcher = { dispatch: jest.fn(async (name, input, scope) => {
      if (failDispatch) throw new AppError(409, 'STALE_TASK_REVISION', 'synthetic');
      const output = rejectFields ? { data: { accepted: false, revision: state.metadata.revision, task_state: state, missing_fields: ['location_ref'], invalid_fields: rejectFields,
        field_status: taskFields.map(field => ({ field, status: state.metadata.field_status[field] })) } }
        : await trustedUpdate(state, turn, input, conversationId, history);
      if (output.workingState) state = output.workingState;
      const observed = new Date().toISOString();
      return { tool_event_id: randomUUID(), tool_name: name, tool_version: 'ai-v3-tools-v1', status: 'ok', task_revision: scope.task_revision,
        observed_at: observed, expires_at: new Date(Date.parse(observed) + 300000).toISOString(), data: output.data, evidence: [], error: null };
    }) };
    const config = getAiV3RuntimeConfig({ AI_V3_ENABLED: 'true', AI_V3_PROVIDER: 'openai', AI_V3_MODEL: 'gpt-6-luna', AI_V3_API_KEY: 'synthetic-key-never-sent', AI_V3_REFERENCE_SECRET: 'ab'.repeat(32) });
    const run = createReasoningLoop({ client, dispatcher, config, emit: (name, data) => events.push({ name, ...data }),
      getContext: async () => ({ state: structuredClone(state), turn, modelContext: { working_task: modelTaskView(state),
        missing_fields: state.metadata.field_status.location_ref === 'user_confirmed' ? [] : ['location_ref'] } }) });
    return { client, dispatcher, events, state: () => state, run: () => run({ scope: { user_id: 'u1', conversation_id: conversationId, turn_id: turn.id, task_revision: state.metadata.revision },
      deadline: new Date(Date.now() + 30000), signal: new AbortController().signal }) };
  }
  const feedback = request => request.input.filter(x => x.role === 'user').map(x => { try { return JSON.parse(x.content); } catch { return null; } }).filter(Boolean);
  const saved = state => { expect(state.metadata.field_status.location_ref).toBe('user_confirmed'); expect(state.metadata.location_authority.status).toBe('active'); };

  test('the server confirms the form location before the first model call', async () => {
    const h = await harness();
    h.client.createResponse.mockResolvedValueOnce(text(done));
    const result = await h.run();
    expect(h.dispatcher.dispatch).toHaveBeenCalledTimes(1);
    const [name, input, scope] = h.dispatcher.dispatch.mock.calls[0];
    expect(name).toBe('update_task_state');
    expect(scope.call_id).toBe('server_form_location');
    expect(input.task).toMatchObject({ location_selection: 'current_form', problem_description: null, needs: [] });
    saved(result.state);
    expect(result.state.metadata.revision).toBe(1);
    expect(feedback(h.client.createResponse.mock.calls[0][0])[0].server_context.missing_fields).toEqual([]);
  });
  test('the Burwood sentence with its selected point is confirmed the same way', async () => {
    const h = await harness({ body: burwoodText, location: burwood });
    h.client.createResponse.mockResolvedValueOnce(text(done));
    saved((await h.run()).state);
  });
  test('a model that keeps asking for the location gets one reminder, and the location stays saved', async () => {
    const h = await harness();
    h.client.createResponse.mockResolvedValue(text(ask));
    const result = await h.run();
    expect(h.client.createResponse).toHaveBeenCalledTimes(2);
    expect(feedback(h.client.createResponse.mock.calls[1][0])).toContainEqual(expect.objectContaining({ type: 'confirmed_location_repair' }));
    expect(result.decision.status).toBe('clarification');
    saved(result.state);
    expect(h.dispatcher.dispatch).toHaveBeenCalledTimes(1);
  });
  test('a rejected server confirmation leaves the location pending and the normal flow continues', async () => {
    const h = await harness({ failDispatch: true });
    h.client.createResponse.mockResolvedValueOnce(text(ask));
    const result = await h.run();
    expect(result.decision.status).toBe('clarification');
    expect(result.state.metadata.location_authority.status).toBe('pending');
    expect(h.client.createResponse).toHaveBeenCalledTimes(1);
  });
  test.each([
    ['conflicting text', 'I need a plumber in Kadıköy. My kitchen tap leaks.', burwood],
    ['no form location', sinkText, null],
  ])('%s: nothing is confirmed by the server', async (_name, body, location) => {
    const h = await harness({ body, location });
    h.client.createResponse.mockResolvedValueOnce(text(ask));
    const result = await h.run();
    expect(h.dispatcher.dispatch).not.toHaveBeenCalled();
    expect(result.state.metadata.field_status.location_ref).toBe('unknown');
  });
  test('a rejected server confirmation is reported with its invalid fields', async () => {
    const h = await harness({ rejectFields: ['needs'] });
    h.client.createResponse.mockResolvedValueOnce(text(ask));
    const result = await h.run();
    expect(h.events).toContainEqual(expect.objectContaining({ name: 'semantic_proposal_failed', code: 'SEMANTIC_PROPOSAL_REJECTED', invalid_fields: ['needs'] }));
    expect(result.state.metadata.location_authority.status).toBe('pending');
  });

  describe('objective replacement and a new form location in the same turn', () => {
    const basic = { id: 'basic_service', description: 'fix my leaking kitchen sink', importance: 'preference' };
    const replacement = 'install a new kitchen tap';
    async function established(need = basic, body = sinkText) {
      const conversationId = randomUUID(), first = { ...turnOf(body, parramatta), processing_status: 'completed' };
      const staged = (await prepare(initialTaskState(), first)).state;
      const input = currentFormInput(staged);
      Object.assign(input.task, { problem_description: need.description, needs: [need] });
      const result = await trustedUpdate(staged, first, input, conversationId);
      expect(result.data.accepted).toBe(true);
      return { conversationId, first, state: result.data.task_state };
    }
    function replacingTurn(description, body = `Actually, I need someone to ${replacement}`) {
      return { ...turnOf(body, burwood, 3), structured_content: { context: { location: burwood,
        objective_change: { action: 'replace', need_id: 'basic_service', description } } } };
    }
    test('the replacement and the new location are confirmed in one update before the model runs', async () => {
      const { conversationId, first, state } = await established();
      const turn = replacingTurn(replacement);
      const h = await harness({ turn, start: state, history: [first], conversationId });
      h.client.createResponse.mockResolvedValueOnce(text(done));
      const result = await h.run();
      expect(h.dispatcher.dispatch.mock.calls[0][1].task.needs).toEqual([{ ...basic, description: replacement }]);
      saved(result.state);
      expect(result.state.metadata.location).toMatchObject({ latitude: burwood.latitude, longitude: burwood.longitude });
      expect(result.state.needs).toEqual([{ ...basic, description: replacement }]);
      expect(result.state.source_refs).toEqual(expect.arrayContaining([
        { field: 'needs', message_id: turn.id, quote: turn.body }, { field: 'location_ref', message_id: turn.id, quote: turn.body }]));
      expect(result.state.metadata.revision).toBe(state.metadata.revision + 1);
      expect(h.client.createResponse).toHaveBeenCalledTimes(1);
    });
    // Model-style proposal: null/empty preserves, booleans keep their current value.
    const preserving = (state, extra = {}) => ({ task: { ...Object.fromEntries(taskFields.filter(f => f !== 'location_ref')
      .map(f => [f, typeof state[f] === 'boolean' ? state[f] : Array.isArray(state[f]) ? [] : null])), location_selection: null, ...extra } });
    async function replacedThisTurn(base = basic, description = replacement) {
      const { conversationId, first, state } = await established(base);
      const turn = replacingTurn(description);
      const staged = (await prepare(state, turn)).state;
      const done = await trustedUpdate(staged, turn, preserving(staged, { needs: [{ ...base, description }], location_selection: 'current_form' }), conversationId, [first]);
      return { conversationId, first, turn, staged, done };
    }
    test('after the turn\'s replacement is saved, a later needs:[] update of another field succeeds', async () => {
      const { conversationId, first, state } = await established();
      const turn = replacingTurn(replacement);
      const h = await harness({ turn, start: state, history: [first], conversationId });
      h.client.createResponse
        .mockResolvedValueOnce({ status: 'completed', output: [{ type: 'function_call', name: 'update_task_state', call_id: 'call_model_1',
          arguments: JSON.stringify(preserving(h.state(), { problem_description: replacement })) }] })
        .mockResolvedValueOnce(text(done));
      const result = await h.run();
      const modelUpdate = await h.dispatcher.dispatch.mock.results[1].value;
      expect(modelUpdate.data).toMatchObject({ accepted: true, invalid_fields: [] });
      expect(result.state.problem_description).toBe(replacement);
      expect(result.state.needs).toEqual([{ ...basic, description: replacement }]);
      saved(result.state);
      expect(result.state.metadata.revision).toBe(state.metadata.revision + 2);
    });
    test('before the replacement is saved, empty needs cannot skip it', async () => {
      const { conversationId, first, state } = await established();
      const turn = replacingTurn(replacement);
      const staged = (await prepare(state, turn)).state;
      const result = await trustedUpdate(staged, turn, preserving(staged, { problem_description: replacement }), conversationId, [first]);
      expect(result.data).toMatchObject({ accepted: false, invalid_fields: ['needs'] });
      expect(result.workingState).toBeNull();
    });
    test('the same description backed only by an earlier turn does not count as replaced in this turn', async () => {
      const already = { ...basic, description: replacement };
      const { conversationId, first, state } = await established(already, `I need a plumber to ${replacement}`);
      const turn = replacingTurn(replacement);
      const staged = (await prepare(state, turn)).state;
      const result = await trustedUpdate(staged, turn, preserving(staged, { problem_description: replacement }), conversationId, [first]);
      expect(result.data).toMatchObject({ accepted: false, invalid_fields: ['needs'] });
    });
    test('a second, different replacement after the saved one is still rejected', async () => {
      const { conversationId, first, turn, done } = await replacedThisTurn();
      const state = done.data.task_state;
      const result = await trustedUpdate(state, turn, preserving(state, { needs: [{ ...basic, description: 'replace the whole kitchen' }] }), conversationId, [first]);
      expect(result.data.accepted).toBe(false);
      expect(result.data.invalid_fields).toContain('needs');
      expect(result.data.task_state).toEqual(state);
    });
    test('the model cannot change importance of the saved replacement', async () => {
      const { conversationId, first, turn, done } = await replacedThisTurn();
      const state = done.data.task_state;
      const result = await trustedUpdate(state, turn, preserving(state, { needs: [{ ...basic, description: replacement, importance: 'hard' }] }), conversationId, [first]);
      expect(result.data.accepted).toBe(false);
      expect(result.data.task_state).toEqual(state);
    });
    test('an exact repeat adds no revision; a real field change adds exactly one', async () => {
      const { conversationId, first, turn, done } = await replacedThisTurn();
      const state = done.data.task_state;
      const repeat = await trustedUpdate(state, turn, preserving(state), conversationId, [first]);
      expect(repeat.data).toMatchObject({ accepted: true, revision: state.metadata.revision });
      expect(repeat.workingState).toBeNull();
      const change = await trustedUpdate(state, turn, preserving(state, { problem_description: replacement }), conversationId, [first]);
      expect(change.data).toMatchObject({ accepted: true, revision: state.metadata.revision + 1 });
      expect(change.data.task_state.needs).toEqual(state.needs);
      expect(change.data.task_state.metadata.location).toEqual(state.metadata.location);
    });
    test('an unauthorized replacement is rejected and nothing is partly written', async () => {
      const { conversationId, first, state } = await established();
      const h = await harness({ turn: replacingTurn('replace the whole kitchen'), start: state, history: [first], conversationId });
      const before = h.state();
      h.client.createResponse.mockResolvedValueOnce(text(ask));
      const result = await h.run();
      expect(h.events).toContainEqual(expect.objectContaining({ name: 'tool_failed', tool_name: 'update_task_state', code: 'INVALID_AI_INPUT' }));
      expect(result.state).toEqual(before);
      expect(result.state.needs).toEqual([basic]);
      expect(result.state.metadata.location_authority.status).toBe('pending');
    });
  });
});
