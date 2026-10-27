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
