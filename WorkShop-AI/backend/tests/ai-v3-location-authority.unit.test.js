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
