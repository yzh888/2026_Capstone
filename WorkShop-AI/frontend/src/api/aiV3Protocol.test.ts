import { expect, it } from 'vitest';
import { AiV3ProtocolError, parseAiConversation, parseConversationPage, parsePublicResponse, parseTurnResult } from './aiV3Protocol';
import { clarification, conversation, grounded, page, recommendation, responseFor, turn } from '../test/aiV3Fixtures';
it('accepts the targeted objective question while retaining strict question-field matching', () => {
  const value = { ...clarification, clarification: {
    question: 'Should I keep the current service objective and add details, or would you like to confirm a replacement in Search?',
    missing_fields: ['needs', 'problem_description'], options: [],
  } };
  expect(parsePublicResponse(value)).toBe(value);
  expect(() => parsePublicResponse({ ...value, clarification: { ...value.clarification, missing_fields: ['location_ref'] } })).toThrow(AiV3ProtocolError);
});

it('accepts the requirements-detail clarification with strict needs-only fields', () => {
  const value = { ...clarification, clarification: { question: 'What specific requirements do you have?', missing_fields: ['needs'], options: [] } };
  expect(parsePublicResponse(value)).toBe(value);
  expect(() => parsePublicResponse({ ...value, clarification: { ...value.clarification, missing_fields: ['location_ref'] } })).toThrow(AiV3ProtocolError);
});

it('accepts complete create/read/submit envelopes without rebuilding server data', () => {
  const create = structuredClone(conversation), read = page(), submit = turn();
  expect(parseAiConversation({ data: create })).toBe(create);
  expect(parseConversationPage({ data: read })).toBe(read);
  expect(parseTurnResult({ data: submit })).toBe(submit);
});
it.each([null, [], {}, { data: null }, { data: conversation, internal: 'private' }])('rejects malformed envelopes %j', value => {
  expect(() => parseAiConversation(value)).toThrow(AiV3ProtocolError);
});
it('rejects the independent missing-task_state reproduction as a safe local error', () => {
  const { task_state: _missing, ...invalid } = page();
  expect(() => parseConversationPage({ data: invalid })).toThrow(AiV3ProtocolError);
});
it.each([
  ['missing id', (v: Record<string, unknown>) => { delete v.id; }],
  ['invalid revision', (v: Record<string, unknown>) => { v.state_revision = -1; }],
  ['invalid timestamp', (v: Record<string, unknown>) => { v.updated_at = '2026-02-31T12:00:00Z'; }],
  ['invalid cursor', (v: Record<string, unknown>) => { v.next_cursor = '0'; }],
  ['missing messages', (v: Record<string, unknown>) => { delete v.messages; }],
  ['incomplete task', (v: Record<string, unknown>) => { v.task_state = { problem_description: null }; }],
])('rejects %s in a successful page', (_name, mutate) => {
  const value = structuredClone(page()) as unknown as Record<string, unknown>; mutate(value);
  expect(() => parseConversationPage({ data: value })).toThrow(AiV3ProtocolError);
});
it('validates stored message fields and their public responses', () => {
  const value = page(); value.messages[0].sequence_no = '-1';
  expect(() => parseConversationPage({ data: value })).toThrow(AiV3ProtocolError);
  value.messages[0].sequence_no = '1'; value.messages[1].response = { ...clarification, status: 'unsupported' } as never;
  expect(() => parseConversationPage({ data: value })).toThrow(AiV3ProtocolError);
});
it.each(['provider_id', 'service_id', 'rank', 'business_name', 'experience_years', 'verification_status', 'rating', 'service', 'coverage', 'rationales', 'caveats', 'evidence_ids', 'observed_at', 'expires_at'])('rejects a card missing required %s', field => {
  const invalid = recommendation() as unknown as Record<string, unknown>; delete invalid[field];
  expect(() => parsePublicResponse(grounded([invalid as never]))).toThrow(AiV3ProtocolError);
});
it('rejects malformed nested rating, rationale, caveat and price shapes', () => {
  const cases = [
    { ...recommendation(), rating: { average: '4.2', count: 1, label: 'Aggregate listing rating' } },
    { ...recommendation(), rationales: [{ need_id: 'sink', relation: 'possible_fit', evidence_ids: [] }] },
    { ...recommendation(), caveats: [{ code: 'quote_required' }] },
    { ...recommendation(), service: { ...recommendation().service, reference_price: { minor: 1250, currency: 'TRY', semantics: 'reference' } } },
  ];
  cases.forEach(card => expect(() => parsePublicResponse(grounded([card as never]))).toThrow(AiV3ProtocolError));
});
it('accepts legitimate nullable fields and an honest no-ratings card with exact money', () => {
  const card = { ...recommendation(), availability: null, rating: { average: null, count: 0, label: 'No ratings yet' as const } };
  const response = grounded([card]);
  expect(parsePublicResponse(response)).toBe(response);
  expect(card.service.reference_price.minor).toBe('900719925474099301');
  expect(parsePublicResponse(grounded([{ ...card, rating: { ...card.rating, count: 2 } }]))).toBeTruthy();
  expect(parseConversationPage({ data: page() }).messages[1].text).toBeNull();
});
it.each([grounded([]), responseFor('unavailable'), responseFor('out_of_scope'), clarification])('accepts legitimate terminal status $status', response => {
  expect(parsePublicResponse(response)).toBe(response);
});
it.each(['processing', 'failed', 'interrupted'] as const)('accepts nullable %s turn response/error fields', status => {
  const value = { ...turn(), status, response: null, error_code: null };
  expect(parseTurnResult({ data: value })).toBe(value);
});
it('rejects malformed turn IDs/status/response and invalid clarification contracts', () => {
  expect(() => parseTurnResult({ data: { ...turn(), turn_id: null } })).toThrow(AiV3ProtocolError);
  expect(() => parseTurnResult({ data: { ...turn(), status: 'ready' } })).toThrow(AiV3ProtocolError);
  expect(() => parseTurnResult({ data: { ...turn(), response: {} } })).toThrow(AiV3ProtocolError);
  expect(() => parsePublicResponse({ ...clarification, clarification: null })).toThrow(AiV3ProtocolError);
});
it('rejects invalid selections instead of sorting, deleting or fabricating cards', () => {
  expect(() => parsePublicResponse(grounded([recommendation('Second', 2)]))).toThrow(AiV3ProtocolError);
  const first = recommendation(); expect(() => parsePublicResponse(grounded([first, { ...first, rank: 2 }]))).toThrow(AiV3ProtocolError);
  expect(() => parsePublicResponse({ ...grounded(), recommendations: [] })).toThrow(AiV3ProtocolError);
});
it('retains only safe operation metadata, never the malformed private DTO or a cause', () => {
  let caught: unknown;
  try { parseTurnResult({ data: { private_user_text: 'PRIVATE-PAYLOAD-MARKER' } }); } catch (error) { caught = error; }
  expect(caught).toBeInstanceOf(AiV3ProtocolError);
  expect(caught).toMatchObject({ name: 'AiV3ProtocolError', operation: 'submit' });
  expect(JSON.stringify(caught)).not.toContain('PRIVATE-PAYLOAD-MARKER');
  expect(String(caught)).not.toContain('private_user_text');
  expect(caught).not.toHaveProperty('cause'); expect(caught).not.toHaveProperty('response');
});

it.each(['x', 'x'.repeat(6000), '  Provider-reported faucet repairs.\nAsk for a quote.  '])('accepts optional description verbatim, preserving the complete response (%#)', description => {
  const first = recommendation('Server first', 1), second = recommendation('Server second', 2);
  first.service.description = description;
  const response = grounded([first, second]);
  expect(parsePublicResponse(response)).toBe(response);
  expect(parseConversationPage({ data: page(response) }).messages[1].response).toBe(response);
  expect(parseTurnResult({ data: turn(response) }).response).toBe(response);
  expect(first.service.description).toBe(description);
  expect(second.service).not.toHaveProperty('description');
  expect(first.service.reference_price.minor).toBe('900719925474099301');
});
it.each(['', ' \n ', null, 42, {}, 'x'.repeat(6001)])('rejects invalid optional description (%#)', description => {
  const card = recommendation(); Object.assign(card.service, { description });
  expect(() => parsePublicResponse(grounded([card]))).toThrow(AiV3ProtocolError);
});
it('keeps required service fields and unknown-field rejection strict with optional description', () => {
  for (const key of ['title', 'category', 'reference_price']) {
    const card = recommendation(); card.service.description = 'Provider text';
    delete (card.service as unknown as Record<string, unknown>)[key];
    expect(() => parsePublicResponse(grounded([card]))).toThrow(AiV3ProtocolError);
  }
  const card = recommendation(); Object.assign(card.service, { description: 'Provider text', description_source: 'model' });
  expect(() => parsePublicResponse(grounded([card]))).toThrow(AiV3ProtocolError);
});
