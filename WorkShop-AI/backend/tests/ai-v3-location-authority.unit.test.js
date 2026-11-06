const { randomUUID } = require('node:crypto');
const { initialTaskState } = require('../src/ai-v3/orchestration/conversation-state');
const { prepareLocationAuthority, hasActiveLocationAuthority } = require('../src/ai-v3/services/location-authority.service');
const { firstText, secondText } = require('./helpers/v3-context-fixtures');
const { createLocationService, normalizePlaceLabel } = require('../src/ai-v3/services/location.service');
const { taskStateSchema } = require('../src/ai-v3/schemas/task-state.schema');

const a = randomUUID(), b = randomUUID(), conversationId = randomUUID(), source = randomUUID();
const places = [{ id: a, city: 'Istanbul', district: 'Kadıköy', country_code: 'TR' },
  { id: b, city: 'Ankara', district: null, country_code: 'TR' },
  { id: randomUUID(), city: 'Istanbul', district: 'Beşiktaş', country_code: 'TR' }];
const catalog = {
  matchingPlaceLabel: async label => places.filter(p => [p.city, p.district].filter(Boolean).map(normalizePlaceLabel).includes(label)),
  publicPlaceMentionExists: async body => places.some(p => [p.city, p.district].filter(Boolean)
    .some(label => ` ${normalizePlaceLabel(body)} `.includes(` ${normalizePlaceLabel(label)} `))),
};
const client = { query: async () => ({ rows: [] }) };
const ref = createLocationService({ secret: Buffer.alloc(32, 9) }).issueLocation(a, { conversation_id: conversationId });
function active() {
  const state = initialTaskState();
  state.location_ref = ref;
  state.metadata.location = { ref, source: 'database_location', precision: 'area_centre', source_id: a,
    latitude: 0, longitude: 0, country_code: 'TR', city: 'Istanbul', district: 'Kadıköy' };
  state.metadata.field_status.location_ref = 'user_confirmed'; state.metadata.revision = 1;
  state.metadata.location_authority = { status: 'active', revision: 1, source_message_id: source, source_sequence_no: 1,
    quotes: [firstText], kind: 'structured', target_location_id: a, active_ref: ref, clarification_message_id: null };
  return taskStateSchema.parse(state);
}
const run = (state, body, location = null) => prepareLocationAuthority(state, { id: randomUUID(), sequence_no: 3, body,
  structured_content: { context: location ? { location } : null } }, { catalog, client, conversationId });

describe('service destination suffix boundary', () => {
  test('unknown geographic suffix revokes existing authority without structured context', async () => {
    const before = active();
    const text = 'Please send a plumber to fix my sink near UnknownTown.';
    expect(hasActiveLocationAuthority(before)).toBe(true);
    expect(before.metadata.location).toMatchObject({ city: 'Istanbul', district: 'Kadıköy' });
    expect(before.metadata.location_authority).toMatchObject({ status: 'active', revision: 1 });
    expect(await catalog.matchingPlaceLabel(normalizePlaceLabel('UnknownTown'))).toEqual([]);
    expect(await catalog.publicPlaceMentionExists(text)).toBe(false);

    const result = await run(before, text, null);

    expect(result.revoke).toBe(true);
    expect(result.state.metadata.location_authority).toMatchObject({ status: 'pending', revision: 2, active_ref: null });
    expect(result.state.metadata.field_status.location_ref).toBe('unknown');
    expect(hasActiveLocationAuthority(result.state)).toBe(false);
    // Revocation restricts the saved point; an unknown name cannot mint a new reference.
    expect(result.state.location_ref).toBe(before.location_ref);
    expect(result.state.metadata.location).toEqual(before.metadata.location);
    expect(before).toEqual(active());
  });

  test('a to-fix job request without a destination retains existing authority', async () => {
    const before = active();
    const result = await run(before, 'Please send a plumber to fix my leaking kitchen sink.', null);

    expect(result).toEqual({ state: before, changed: false, revoke: false });
    expect(hasActiveLocationAuthority(result.state)).toBe(true);
    expect(result.state.metadata.location_authority.revision).toBe(1);
    expect(before).toEqual(active());
  });

  test('a leak near the kitchen window remains a local repair detail', async () => {
    const before = active();
    const result = await run(before, 'The pipe is leaking near the kitchen window.', null);

    expect(result).toEqual({ state: before, changed: false, revoke: false });
    expect(hasActiveLocationAuthority(result.state)).toBe(true);
    expect(result.state.metadata.location_authority.revision).toBe(1);
    expect(before).toEqual(active());
  });
});

describe('bounded repair details and unresolved service geography', () => {
  test.each([
    'Please send a plumber to fix my sink near Unknown Road.',
    'Please send a plumber to fix my sink opposite UnknownTown.',
    'Please send a plumber to fix my sink opposite Unknown Road.',
    'I need a plumber to fix my sink near UnknownTown.',
    'The pipe leaks near UnknownTown.',
    'The pipe is leaking near the kitchen window in Ankara.',
    'The pipe leaks near the kitchen window opposite UnknownTown.',
    'The pipe leaks near UnknownTown near the kitchen window.',
  ])('unresolved geography restricts active authority: %s', async text => {
    const before = active();
    const result = await run(before, text, null);
    expect(result.revoke).toBe(true);
    expect(result.state.metadata.location_authority).toMatchObject({ status: 'pending', revision: 2, active_ref: null });
    expect(result.state.metadata.field_status.location_ref).toBe('unknown');
    expect(hasActiveLocationAuthority(result.state)).toBe(false);
    expect(result.state.location_ref).toBe(before.location_ref);
    expect(before).toEqual(active());
  });

  const localDetails = [
    'The pipe leaks near the kitchen window.',
    'The pipe is leaking.',
    'My faucet is leaking opposite the bathroom door.',
    'Please send a plumber to fix my sink near the kitchen window.',
  ];
  test.each(localDetails)('a bounded local detail preserves active authority: %s', async text => {
    const before = active();
    expect(await run(before, text, null)).toEqual({ state: before, changed: false, revoke: false });
  });

  test.each([
    'The pipe is leaking near the kitchen window.',
    'Please send a plumber to fix my sink near UnknownTown.',
  ])('a detail never establishes or revives authority: %s', async text => {
    const pending = (await run(active(), 'Not Kadıköy anymore.')).state;
    for (const before of [initialTaskState(), pending]) {
      for (const selector of [null, { location_id: a, precision: 'area_centre' }]) {
        const result = await run(before, text, selector);
        expect(hasActiveLocationAuthority(result.state)).toBe(false);
        expect(result.state.metadata.field_status.location_ref).toBe('unknown');
        expect(result.state.metadata.location_authority.kind).not.toBe('structured');
      }
    }
  });

  test('an unresolved geographic suffix cannot be overruled by an old or new selector', async () => {
    for (const selector of [{ location_id: a, precision: 'area_centre' }, { location_id: b, precision: 'area_centre' },
      { latitude: -33.8, longitude: 151, label: 'UnknownTown', precision: 'area_centre' }]) {
      const result = await run(active(), 'Please send a plumber to fix my sink near UnknownTown.', selector);
      expect(result.revoke).toBe(true);
      expect(result.state.metadata.location_authority).toMatchObject({ status: 'pending', kind: 'uncertain', revision: 2, active_ref: null });
      expect(hasActiveLocationAuthority(result.state)).toBe(false);
    }
  });

  test('a new catalogue selector still stages its own authority on a bounded repair detail', async () => {
    const result = await run(active(), 'The pipe is leaking near the kitchen window.', { location_id: b, precision: 'area_centre' });
    expect(result.revoke).toBe(true);
    expect(result.state.metadata.location_authority).toMatchObject({ status: 'pending', kind: 'structured', target_location_id: b, revision: 2 });
    expect(hasActiveLocationAuthority(result.state)).toBe(false);
  });

  test('the existing leaks grammar still permits a fresh form selection to stage proof', async () => {
    const result = await run(initialTaskState(), 'The pipe leaks.', { location_id: a, precision: 'area_centre' });
    expect(result.state.metadata.location_authority).toMatchObject({ status: 'pending', kind: 'structured', target_location_id: a });
    expect(hasActiveLocationAuthority(result.state)).toBe(false);
  });

  test('a catalogue-external selection retains #131 label agreement for a bounded repair detail', async () => {
    const point = { latitude: -33.8774, longitude: 151.1037, label: 'Burwood, Sydney NSW 2134', precision: 'area_centre' };
    const result = await run(initialTaskState(), 'I need a plumber in Burwood. The pipe is leaking near the kitchen window.', point);
    expect(result.state.metadata.location_authority).toMatchObject({ status: 'pending', kind: 'structured', target_location_id: null });
    expect(hasActiveLocationAuthority(result.state)).toBe(false);
    const conflict = await run(active(), 'I need a plumber in Ankara. The pipe is leaking near the kitchen window.', point);
    expect(conflict.revoke).toBe(true);
    expect(conflict.state.metadata.location_authority.kind).toBe('conflict');
  });
});

const sinkFollowup = 'There is also water dripping underneath the sink. Please keep repairing the kitchen tap as my main task. What options do I have?';
const continuations = [
  sinkFollowup,
  'There is also water dripping underneath the sink.',
  'Please keep repairing the kitchen tap as my main task.',
  'What options do I have?',
  'There is water under the sink.',
  "There's also a leak underneath.",
  'There’s water leaking under my sink.',
  'Please keep repairing my tap.',
  'Please keep fixing our kitchen faucet.',
  'What other options do I have?',
  'How much would it cost?',
  'Can someone come tomorrow?',
  'Could the provider come tomorrow morning?',
  'The address is still Kadıköy.',
  'The service address is still Kadıköy, Istanbul.',
];

test.each(continuations)('active authority survives a bounded continuation without changing any proof: %s', async text => {
  const before = active(), result = await run(before, text);
  expect(result).toEqual({ state: before, changed: false, revoke: false });
  expect(hasActiveLocationAuthority(result.state)).toBe(true);
  expect(result.state.metadata.location_authority.revision).toBe(1);
  expect(before).toEqual(active());
});

test.each(continuations)('continuation cannot establish or revive authority, including a carried selector: %s', async text => {
  const pending = (await run(active(), 'Not Kadıköy anymore.')).state;
  for (const before of [initialTaskState(), pending]) {
    for (const selection of [null, { location_id: a, precision: 'area_centre' }]) {
      const result = await run(before, text, selection);
      expect(result.revoke).toBe(false);
      expect(hasActiveLocationAuthority(result.state)).toBe(false);
      expect(result.state.metadata.location_authority.revision).toBe(before.metadata.location_authority.revision);
      expect(['structured', 'service_text', 'clarification']).not.toContain(result.state.metadata.location_authority.kind);
      expect(result.state.metadata.location_authority.active_ref).toBeNull();
    }
  }
});

test.each(['How much would it cost?', 'There is water under the sink.'])('an explicit first-turn service destination still requires its own proof alongside %s', async text => {
  const message = { id: randomUUID(), sequence_no: 1, body: `${firstText} ${text}`, structured_content: { context: null } };
  const prepared = await prepareLocationAuthority(initialTaskState(), message, { catalog, client, conversationId });
  expect(prepared.revoke).toBe(false);
  expect(prepared.state.metadata.revision).toBe(0);
  expect(prepared.state.metadata.location_authority).toMatchObject({ status: 'pending', kind: 'service_text', target_location_id: a });
  expect(hasActiveLocationAuthority(prepared.state)).toBe(false);
  const { locationAuthorization } = require('../src/ai-v3/services/location-authority.service');
  const refs = [{ message, ref: { field: 'location_ref', message_id: message.id, quote: message.body } }];
  const ctx = { state: prepared.state, scope: { turn_id: message.id }, catalog, client, ledger: { results: [] } };
  // Explicit text is still insufficient without the matching resolver evidence.
  expect(await locationAuthorization(active().metadata.location, refs, ctx)).toBeNull();
});

test.each([
  'There is water under the sink in Ankara.',
  "There's also a leak underneath at the other address.",
  'There is water under the sink over there.',
  'There is water under the sink in UnknownTown.',
  'Please keep repairing my tap in Ankara.',
  'Please keep repairing my tap at 12 Unknown Road.',
  'What other options do I have in Beşiktaş?',
  'Can someone come tomorrow to UnknownTown?',
  'Can they come over there instead?',
  "It's for my sister in Beşiktaş.",
  "I don't need the service at that address.",
  "Actually, I'm in Ankara now.",
  'The address is still Ankara.',
  'The address is still UnknownTown.',
  'There is water under the sink. Not Kadıköy anymore.',
  'Please keep repairing my tap. I need the service in Ankara.',
  'What options do I have? Please move the job somewhere else.',
  'There is water under the sink. My service address is unknown.',
  'Please keep repairing my tap. Unrecognized instructions must not be ignored.',
])('continuation never hides a destination, withdrawal or unknown clause: %s', async text => {
  for (const selection of [null, { location_id: a, precision: 'area_centre' }]) {
    const result = await run(active(), text, selection);
    expect(result.revoke).toBe(true);
    expect(result.state.metadata.location_authority).toMatchObject({ status: 'pending', revision: 2, active_ref: null });
    expect(result.state.metadata.field_status.location_ref).toBe('unknown');
    expect(hasActiveLocationAuthority(result.state)).toBe(false);
  }
});

test('a continuation does not suppress the public-place catalogue guard', async () => {
  const result = await prepareLocationAuthority(active(), { id: randomUUID(), sequence_no: 3,
    body: sinkFollowup, structured_content: { context: null } },
  { catalog: { ...catalog, publicPlaceMentionExists: async () => true }, client, conversationId });
  expect(result.revoke).toBe(true);
  expect(result.state.metadata.location_authority).toMatchObject({ status: 'pending', kind: 'uncertain', revision: 2 });
});

test('a continuation cannot conceal a mismatched current selector', async () => {
  const result = await run(active(), sinkFollowup, { location_id: b, precision: 'area_centre' });
  expect(result.revoke).toBe(true);
  expect(hasActiveLocationAuthority(result.state)).toBe(false);
  expect(result.state.metadata.location_authority.target_location_id).not.toBe(a);
});

function refinementFixture() {
  // Real parser, binder, validator and reference signatures; SELECTs are the
  // existing in-memory fixture. This is not PostgreSQL/persistence evidence.
  const { fixture, basic } = require('./helpers/v3-context-fixtures');
  const f = fixture(), locationService = createLocationService({ secret: Buffer.alloc(32, 9) });
  const signed = locationService.issueLocation(f.ids.location, f.ctx.scope);
  f.state.location_ref = signed;
  f.state.metadata.location.ref = signed;
  f.state.source_refs = f.state.source_refs.filter(r => r.field !== 'location_ref').concat({
    field: 'location_ref', message_id: f.ids.first, quote: firstText,
  });
  f.state.metadata.location_authority = { status: 'active', revision: 1, kind: 'service_text',
    source_message_id: f.ids.first, source_sequence_no: 1, quotes: [firstText],
    target_location_id: f.ids.location, active_ref: signed, clarification_message_id: null };
  f.messages[1].body = sinkFollowup;
  f.ctx.locationService = locationService;
  f.ctx.catalog = { ...catalog, activeCategories: async () => [{ id: f.ids.category }],
    matchingPlaceLabel: async label => ['Istanbul', 'Kadıköy'].map(normalizePlaceLabel).includes(label)
      ? [{ id: f.ids.location, city: 'Istanbul', district: 'Kadıköy', country_code: 'TR' }] : [],
    location: async id => id === f.ids.location
      ? { id, ...f.state.metadata.location, updated_at: new Date() } : null };
  f.refinement = { ...f.proposal(), problem_description: basic.description,
    needs: [basic, { id: 'sink_drip', description: 'water dripping underneath the sink', importance: 'preference' }] };
  return f;
}

test('exact live continuation reaches the trusted update at revision 1 and retains independent need provenance at revision 2', async () => {
  const f = refinementFixture(), before = structuredClone(f.state);
  const prepared = await prepareLocationAuthority(f.state, f.ctx.turn,
    { catalog: f.ctx.catalog, client: f.client, conversationId: f.ids.conversation });
  expect(prepared).toEqual({ state: before, changed: false, revoke: false });
  f.ctx.state = prepared.state;
  const result = await f.update(f.refinement);
  expect(result.data).toMatchObject({ accepted: true, revision: 2, invalid_fields: [] });
  expect(result.workingState.needs).toEqual(f.refinement.needs);
  expect(result.workingState.source_refs.filter(r => r.field === 'needs')).toEqual([
    { field: 'needs', message_id: f.ids.first, quote: firstText },
    { field: 'needs', message_id: f.ids.current, quote: sinkFollowup },
  ]);
  expect(result.workingState.metadata.location_authority).toEqual(before.metadata.location_authority);
  expect(result.workingState.location_ref).toBe(before.location_ref);
  expect(f.state).toEqual(before);
});

test('the retained continuation authority still requires its exact owned original message', async () => {
  const { activeSourceIsOwned } = require('../src/ai-v3/services/location-authority.service');
  const f = refinementFixture();
  const prepared = await prepareLocationAuthority(f.state, f.ctx.turn,
    { catalog: f.ctx.catalog, client: f.client, conversationId: f.ids.conversation });
  const sourceClient = { query: jest.fn(async (sql, params) => {
    expect(sql).toContain("conversation_id=$1 AND id=$2 AND role='user'");
    return { rows: f.messages.filter(message => message.conversation_id === params[0]
      && message.id === params[1] && message.role === 'user'
      && message.processing_status === 'completed' && BigInt(message.sequence_no) <= BigInt(params[2])) };
  }) };
  const ctx = { ...f.ctx, client: sourceClient };
  expect(await activeSourceIsOwned(prepared.state, ctx)).toBe(true);
  f.messages[0].conversation_id = randomUUID();
  expect(await activeSourceIsOwned(prepared.state, ctx)).toBe(false);
  expect(sourceClient.query).toHaveBeenCalledTimes(2);
});

test.each(['stale revision', 'foreign reference'])('continuation does not bypass the trusted %s rejection', async kind => {
  const f = refinementFixture(), before = structuredClone(f.state);
  const args = await f.bind(f.refinement);
  if (kind === 'stale revision') {
    args.expected_revision = 0;
    await expect(f.validate(args)).rejects.toThrow('STALE_TASK_REVISION');
  } else {
    args.task.location_ref = f.ctx.locationService.issueLocation(f.ids.location,
      { ...f.ctx.scope, conversation_id: randomUUID() });
    const result = await f.validate(args);
    expect(result.data.accepted).toBe(false);
    expect(result.data.invalid_fields).toContain('location_ref');
    expect(result.workingState).toBeNull();
  }
  expect(f.state).toEqual(before);
});

test('price inquiry stages owned authority and still requires the matching resolver observation', async () => {
  const { locationAuthorization } = require('../src/ai-v3/services/location-authority.service');
  const message = { id: randomUUID(), sequence_no: 3, body: 'How much does a plumber usually charge in Ankara?', structured_content: { context: null } };
  const prepared = await prepareLocationAuthority(initialTaskState(), message, { catalog, client, conversationId });
  expect(prepared.state.metadata.location_authority).toMatchObject({ status: 'pending', kind: 'service_text', target_location_id: b });
  expect(hasActiveLocationAuthority(prepared.state)).toBe(false);
  const service = createLocationService({ secret: Buffer.alloc(32, 9) });
  const signed = service.issueLocation(b, { conversation_id: conversationId });
  const location = await service.resolveReference(signed, { conversation_id: conversationId }, {
    location: async () => ({ ...places[1], latitude: 1, longitude: 2, updated_at: new Date() }),
  }, client);
  const refs = [{ message, ref: { field: 'location_ref', message_id: message.id, quote: message.body } }];
  const ctx = { state: prepared.state, scope: { turn_id: message.id }, catalog, client, ledger: { results: [] } };
  expect(await locationAuthorization(location, refs, ctx)).toBeNull();
  ctx.ledger.results.push({ tool_name: 'resolve_location', data: { ambiguous: false, matches: [{ location_id: b, location_ref: signed }] } });
  expect(await locationAuthorization(location, refs, ctx)).toMatchObject({ status: 'active', target_location_id: b, active_ref: signed });
  expect(await locationAuthorization(location, [], ctx)).toBeNull();
  expect(await locationAuthorization({ ...location, source_id: a }, refs, ctx)).toBeNull();
});

test.each([
  'How much does a plumber usually charge in UnknownTown?',
  'How much does a plumber usually charge in Istanbul?', // Multiple public rows.
  'My sister asks how much does a plumber usually charge in Ankara?',
  'How much does a plumber usually charge in Ankara or Kadıköy?',
  'How much does a plumber usually charge in Ankara? Do not use Ankara.',
])('price wording never bypasses ambiguity, ownership or negative context: %s', async text => {
  const result = await run(initialTaskState(), text);
  expect(hasActiveLocationAuthority(result.state)).toBe(false);
  expect(['service_text', 'structured', 'clarification']).not.toContain(result.state.metadata.location_authority.kind);
});

test('a price inquiry for a new destination revokes old location authority', async () => {
  const result = await run(active(), 'How much does an electrician typically charge in Ankara?');
  expect(result.revoke).toBe(true);
  expect(result.state.metadata.location_authority).toMatchObject({ status: 'pending', kind: 'service_text', target_location_id: b });
  expect(hasActiveLocationAuthority(result.state)).toBe(false);
});

test('the exact Director question stages a known synthetic fixture without special-casing its name', async () => {
  const fixture = { id: randomUUID(), city: 'Synthetic City', district: null, country_code: 'TR' };
  const result = await prepareLocationAuthority(initialTaskState(), { id: randomUUID(), sequence_no: 1,
    body: 'How much does a plumber usually charge in Synthetic City?', structured_content: { context: null } },
    { catalog: { ...catalog, matchingPlaceLabel: async label => label === 'synthetic city' ? [fixture] : [] }, client, conversationId });
  expect(result.state.metadata.location_authority).toMatchObject({ status: 'pending', kind: 'service_text', target_location_id: fixture.id });
  expect(result.state.location_ref).toBeNull();
});

test.each([null, { location_id: a, precision: 'area_centre' }])('initial owned purpose/location stages without committed revision: %j', async location => {
  const result = await run(initialTaskState(), firstText, location);
  expect(result.state.metadata.location_authority.status).toBe('pending');
  expect(result.revoke).toBe(false); expect(result.state.metadata.revision).toBe(0);
});
test.each(['I am in Kadıköy, Istanbul.', 'Kadıköy', 'I live in Kadıköy.'])('bare geography grants no service authority: %s', async text => {
  const result = await run(initialTaskState(), text);
  expect(hasActiveLocationAuthority(result.state)).toBeFalsy();
  expect(result.state.metadata.location_authority.status).toBe('unconfirmed');
});
test.each([secondText, 'The bathroom drain is clogged. Please reconsider the provider.',
  'I need repairs at night.',
  'Only verified providers', 'Allow unverified providers',
  'Require published schedule overlap', 'Schedule overlap is optional',
  'My budget is 100 TRY.',
  'The service location is still Kadıköy, Istanbul.', 'I need the service in Kadıköy, Istanbul.',
  'My sister lives in Ankara. Please explain the reference price.'])('unchanged or incidental context retains valid authority: %s', async text => {
  const before = active(), result = await run(before, text);
  expect(result.revoke).toBe(false); expect(result.state).toEqual(before);
});
test.each([
  'I mean a standard plumbing job, fixed price for one job.',
  'I mean a standard plumbing job, fixed price for two jobs.',
  'I mean a standard plumbing job, fixed price for 2 jobs.',
  'I mean a standard plumbing job, hourly for one hour.',
  'I need hourly pricing for one hour for the plumbing job.',
  'Is the quote I received higher than comparable local listings?',
  'I mean a standard plumbing job.',
  'Actually, I need a standard faucet repair.',
  'The materials are excluded.',
  'The materials are included.',
  'The labour is included.',
  'What about the price history for that job?',
])('same-task package clarification retains the exact active state: %s', async text => {
  const before = active(), result = await run(before, text);
  expect(result.revoke).toBe(false);
  expect(result.changed).toBe(false);
  expect(result.state).toEqual(before);
  expect(hasActiveLocationAuthority(result.state)).toBe(true);
});
test.each([
  'I mean a standard plumbing job, fixed price for one job.',
  'I mean a standard plumbing job, fixed price for two jobs.',
  'I mean a standard plumbing job, fixed price for 2 jobs.',
  'The materials are excluded.',
])('scope wording cannot establish or revive authority: %s', async text => {
  expect(hasActiveLocationAuthority((await run(initialTaskState(), text)).state)).toBe(false);
  const revoked = (await run(active(), 'Not Kadıköy anymore.')).state;
  const after = await run(revoked, text);
  expect(after.state).toEqual(revoked);
  expect(after.revoke).toBe(false);
});
test.each([
  'I need two jobs in Synthetic Remote City',
  'Not Synthetic City anymore',
  'I need the job in another city',
  "I don't know where I need this yet",
  'How much does a plumber cost in my area in a different city?',
  'I mean a standard plumbing job, fixed price for two jobs in Ankara.',
  'I mean a standard plumbing job, fixed price for two jobs. Not Kadıköy anymore.',
  'I mean a standard plumbing job, fixed price for two jobs. I need the service in Ankara. The location is still Kadıköy, Istanbul.',
  'I mean a standard plumbing job in Ankara.',
  'I mean a standard plumbing job, fixed price for one job in UnknownTown.',
  'I mean a standard plumbing job. Actually, I need this in Ankara.',
  'I mean a standard plumbing job. Not Kadıköy anymore.',
  "I don't know where I need it yet.",
  'The materials are excluded in Ankara.',
  'The materials are excluded. Send the plumber somewhere else.',
  'I mean a standard plumbing job, but use the previous location.',
  'I mean somewhere else.',
])('scope wording cannot hide replacement, withdrawal or uncertainty: %s', async text => {
  const result = await run(active(), text);
  expect(result.revoke).toBe(true);
  expect(result.state.metadata.location_authority.status).toBe('pending');
  expect(result.state.metadata.location_authority.revision).toBe(2);
});
test.each(['one job', 'two jobs'])('scope continuation %s cannot overrule a conflicting owned structured location', async quantity => {
  const result = await run(active(), `I mean a standard plumbing job, fixed price for ${quantity}.`,
    { location_id: b, precision: 'area_centre' });
  expect(result.revoke).toBe(true);
  expect(hasActiveLocationAuthority(result.state)).toBe(false);
});
test.each(['one job', 'two jobs'])('a scope answer %s with a stale carried form cannot authorize a revoked destination', async quantity => {
  const { locationAuthorization } = require('../src/ai-v3/services/location-authority.service');
  const revoked = (await run(active(), 'Not Kadıköy anymore.')).state;
  const message = { id: randomUUID(), sequence_no: 5,
    body: `I mean a standard plumbing job, fixed price for ${quantity}.`,
    structured_content: { context: { location: { location_id: a, precision: 'area_centre' } } } };
  const result = await prepareLocationAuthority(revoked, message, { catalog, client, conversationId });
  expect(result.state.metadata.location_authority.kind).toBe('uncertain');
  expect(result.state.metadata.location_authority.revision).toBe(revoked.metadata.location_authority.revision);
  const refs = [{ message, ref: { field: 'location_ref', message_id: message.id, quote: message.body } }];
  expect(await locationAuthorization(revoked.metadata.location, refs,
    { state: result.state, scope: { turn_id: message.id }, catalog, client, ledger: { results: [] } })).toBeNull();
});
test('a catalogue place hidden inside scope wording still revokes authority', async () => {
  const result = await prepareLocationAuthority(active(), { id: randomUUID(), sequence_no: 3,
    body: 'I mean a standard plumbing job.', structured_content: { context: null } },
    { catalog: { ...catalog, publicPlaceMentionExists: async () => true }, client, conversationId });
  expect(result.revoke).toBe(true);
  expect(result.state.metadata.location_authority.kind).toBe('uncertain');
});
test.each(['one job', 'two jobs'])('retaining a scope clarification %s does not bypass owned provenance checks', async quantity => {
  const { activeSourceIsOwned } = require('../src/ai-v3/services/location-authority.service');
  const before = active();
  before.source_refs = [{ field: 'location_ref', message_id: source, quote: firstText }];
  const result = await run(before, `I mean a standard plumbing job, fixed price for ${quantity}.`);
  const message = { id: source, sequence_no: 1, body: firstText,
    structured_content: { context: { location: { location_id: a, precision: 'area_centre' } } } };
  const owned = { query: jest.fn(async () => ({ rows: [message] })) };
  const ctx = { scope: { conversation_id: conversationId, turn_id: randomUUID() }, turn: { sequence_no: 3 }, client: owned };
  expect(await activeSourceIsOwned(result.state, ctx)).toBe(true);
  owned.query.mockResolvedValue({ rows: [] }); // Foreign, failed or revoked source is not eligible in the owned query.
  expect(await activeSourceIsOwned(result.state, ctx)).toBe(false);
  expect(owned.query.mock.calls[0][1][0]).toBe(conversationId);
  const stale = structuredClone(result.state); stale.metadata.location_authority.source_sequence_no++;
  owned.query.mockResolvedValue({ rows: [message] });
  expect(await activeSourceIsOwned(stale, ctx)).toBe(false);
});
test.each(['Actually, I need the service in Ankara.', 'Please send an electrician to Ankara.',
  'I do not need the service in Kadıköy.', 'Not Kadıköy.', 'Could you send a plumber to Beşiktaş instead?',
  'Please help at the other place.', 'I need the service in Istanbul.',
  'The kitchen is in Ankara.',
  'My sister lives in Ankara and I need the service elsewhere.',
  'Please move the job somewhere else.',
  'Could you help in Ankara?', 'Le travail est à Ankara.',
  'Please reconsider the provider for Ankara.',
  'The faucet drips in UnknownTown.', 'I need repairs here.',
  'I need the service in Ankara. The location is still Kadıköy, Istanbul.'])('changes/withdrawal/ambiguity revoke before runtime: %s', async text => {
  const result = await run(active(), text);
  expect(result.revoke).toBe(true); expect(result.state.metadata.location_authority.status).toBe('pending');
  expect(result.state.metadata.location_authority.revision).toBe(2);
  expect(hasActiveLocationAuthority(result.state)).toBeFalsy();
  expect(result.state.metadata.field_status.location_ref).toBe('unknown');
});
test('a stale carried form cannot overrule a different or uncertain textual destination', async () => {
  const result = await run(active(), 'Could you send a plumber to Beşiktaş instead?', { location_id: a, precision: 'area_centre' });
  expect(result.revoke).toBe(true); expect(result.state.metadata.location_authority.kind).toBe('uncertain');
});
test('a stale carried catalogue selection cannot override an explicit new service destination', async () => {
  const result = await run(active(), 'I need the service in Ankara.', { location_id: a, precision: 'area_centre' });
  expect(result.revoke).toBe(true);
  expect(result.state.metadata.location_authority.kind).toBe('conflict');
  expect(result.state.metadata.location_authority.target_location_id).not.toBe(a);
});
test('a carried unchanged coordinate selection cannot override a different declared destination', async () => {
  const state = active(), point = createLocationService({ secret: Buffer.alloc(32, 9) })
    .issuePoint({ latitude: 0, longitude: 0 }, { conversation_id: conversationId });
  state.location_ref = point;
  Object.assign(state.metadata.location, { ref: point, source: 'user_selected_coordinates', source_id: null, city: null, district: null, country_code: null });
  Object.assign(state.metadata.location_authority, { active_ref: point, target_location_id: null });
  const result = await run(state, 'I need the service in Ankara.', { latitude: 0, longitude: 0, precision: 'user_point' });
  expect(result.revoke).toBe(true); expect(result.state.metadata.location_authority.kind).toBe('conflict');
});
test('the old catalogue point cannot bypass a new destination by changing selector representation', async () => {
  const result = await run(active(), 'I need the service in Ankara.', { latitude: 0, longitude: 0, precision: 'area_centre' });
  expect(result.revoke).toBe(true); expect(result.state.metadata.location_authority.kind).toBe('conflict');
});
test('bounded positive service purpose supports another trade without hardcoded acceptance wording', async () => {
  const result = await run(initialTaskState(), 'I need cleaning in Ankara.');
  expect(result.state.metadata.location_authority).toMatchObject({ status: 'pending', kind: 'service_text', target_location_id: b });
  expect(result.revoke).toBe(false);
});
test('a pending location requires explicit new confirmation, not an ordinary symptom or old reference', async () => {
  const pending = (await run(active(), 'Actually, I need the service in Ankara.')).state;
  const ordinary = await run(pending, 'The faucet drips every evening.');
  expect(ordinary.state.metadata.location_authority.status).toBe('pending');
  expect(hasActiveLocationAuthority(ordinary.state)).toBeFalsy();
  const confirm = await run(pending, 'Use this service location.', { location_id: b, precision: 'area_centre' });
  expect(confirm.state.metadata.location_authority.kind).toBe('structured');
  expect(confirm.state.metadata.location_authority.target_location_id).toBe(b);
});
test('public task projection hides proof and normalizes legacy absence without authority', () => {
  const { publicTaskState } = require('../src/ai-v3/schemas/location-authority.schema');
  expect(publicTaskState(active()).metadata.location_authority).toEqual({ status: 'active', revision: 1 });
  const legacy = initialTaskState(); delete legacy.metadata.location_authority;
  expect(publicTaskState(taskStateSchema.parse(legacy)).metadata.location_authority).toEqual({ status: 'unconfirmed', revision: 0 });
});
test.each([{ status: 'active', revision: 1, active_ref: 'forged' }, { status: 'active', revision: -1 },
  { status: 'active', revision: 0 },
  { status: 'pending', revision: 1 }])('strict grounded DTO rejects malformed or inactive authority %j', authority => {
  const { publicResponseSchema } = require('../src/ai-v3/schemas/public-response.schema');
  const { card, publicResponse } = require('./helpers/v3-context-fixtures');
  const response = publicResponse([card()]); response.metadata.location_authority = authority;
  expect(publicResponseSchema.safeParse(response).success).toBe(false);
});
describe('form selection with ordinary symptom wording and fixed confirmations', () => {
  const tap = 'My kitchen tap keeps dripping even when fully closed. I need a plumber to repair it.';
  const point = { latitude: -33.8774, longitude: 151.1037, label: 'Burwood, Sydney NSW 2134', precision: 'area_centre' };

  test('a progressive symptom description with a current form selection stages structured proof', async () => {
    const pointResult = await run(initialTaskState(), tap, point);
    expect(pointResult.state.metadata.location_authority).toMatchObject({ status: 'pending', kind: 'structured', target_location_id: null });
    const catalogue = await run(initialTaskState(), tap, { location_id: a, precision: 'area_centre' });
    expect(catalogue.state.metadata.location_authority).toMatchObject({ status: 'pending', kind: 'structured', target_location_id: a });
    expect(hasActiveLocationAuthority(catalogue.state)).toBe(false);
  });

  test('the same symptom description without a selection grants nothing', async () => {
    const before = initialTaskState();
    const result = await run(before, tap, null);
    expect(result.changed).toBe(false);
    expect(hasActiveLocationAuthority(result.state)).toBe(false);
  });

  test.each(['Please use the location I selected.', 'Use my selected location', 'Seçtiğim konumu kullan', 'Bu hizmet konumunu kullan.'])(
    'the fixed confirmation %s stages the current form selection', async body => {
      const pending = (await run(active(), 'Actually, I need the service in Ankara.')).state;
      const confirm = await run(pending, body, { location_id: b, precision: 'area_centre' });
      expect(confirm.state.metadata.location_authority).toMatchObject({ status: 'pending', kind: 'structured', target_location_id: b });
    });

  test('a confirmation phrase without a selection grants nothing', async () => {
    const result = await run(initialTaskState(), 'Please use the location I selected.', null);
    expect(result.changed).toBe(false);
    expect(hasActiveLocationAuthority(result.state)).toBe(false);
  });

  test('symptom wording still cannot hide a destination or a catalogue place', async () => {
    for (const body of ['My kitchen tap keeps dripping in Kadıköy. I need a plumber to repair it.',
      'My kitchen tap keeps dripping near the station.', 'My Ankara kitchen tap keeps dripping.']) {
      const result = await run(initialTaskState(), body, point);
      expect(result.state.metadata.location_authority).toMatchObject({ status: 'pending', kind: 'uncertain' });
    }
  });

  test('withdrawal wording is unchanged by the symptom vocabulary', async () => {
    const result = await run(active(), 'I no longer need the service.', null);
    expect(result.state.metadata.location_authority).toMatchObject({ status: 'pending', kind: 'withdrawal' });
    expect(result.revoke).toBe(true);
  });
});
