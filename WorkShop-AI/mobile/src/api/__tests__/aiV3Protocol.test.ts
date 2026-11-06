import { AiV3ProtocolError, parseAiConversation, parseConversationPage, parsePublicResponse, parseTurnResult } from '../aiV3Protocol';
import i18n from '../../i18n';
import { messageForError, userMessageText } from '../../utils/errors';
import { assistantSchedule } from '../../utils/assistantSchedule';
import { caveatText, optionText, questionText, rationaleText, replyText, scheduleErrorMessage } from '../../components/assistant/responseText';
import type { AiRecommendation, AiTaskState, GroundedResponse, TaskResponse } from '../../types/aiV3';

const id = '11111111-1111-4111-8111-111111111111';
const evidence = '33333333-3333-4333-8333-333333333333';
const serverRationale = 'The listing title is "Sink repair"; The reference listing price in minor units is 150000 TRY; request a quote. This may fit your stated need: lavabo sızdırıyor';
const recommendation: AiRecommendation = {
  provider_id: id, service_id: id, rank: 1, business_name: 'Usta Ltd', experience_years: 3, verification_status: 'verified',
  rating: { average: null, count: 0, label: 'No ratings yet' },
  service: { title: 'Sink repair', description: 'Provider-reported sink repair service.', category: { id, name: 'Plumbing', slug: 'plumbing' }, reference_price: { minor: '150000', currency: 'TRY', semantics: 'reference' } },
  coverage: { city: 'Istanbul', district: null, country_code: 'TR', distance_km: 2, radius_km: 10, coverage: true, distance_basis: 'service_area_centre', location_precision: 'user_point' },
  availability: null,
  rationales: [{ need_id: 'basic_service', relation: 'possible_fit', evidence_ids: [evidence], text: serverRationale,
    facts: [{ path: '/service/title', value: '"Sink repair"' }, { path: '/service/price_minor', value: '150000' }], need_description: 'lavabo sızdırıyor' }],
  caveats: [{ code: 'no_reviews', message: 'No ratings yet; review text or sentiment was not inspected.' }],
  evidence_ids: [evidence], observed_at: '2026-10-18T00:00:00Z', expires_at: '2026-10-19T00:00:00Z',
};
const grounded: GroundedResponse = {
  status: 'recommendations', clarification: null, recommendations: [recommendation],
  message: 'Grounded provider options for your task. Reference prices require a quote.', task_revision: 1, next_action: 'contact_provider',
  coverage: { basis: 'eligible_database_subset', search_complete: false },
  caveats: [{ code: 'incomplete_candidate_set', message: 'These options use a bounded eligible database subset, not all possible providers.' }],
  metadata: { schema_version: 'ai-v3-phase4-decision-v1', prompt_version: null, location_authority: { status: 'active', revision: 1 } },
};
const clarification: TaskResponse = {
  status: 'clarification', message: 'Please answer the task question to continue.', next_action: 'answer_clarification', task_revision: 1,
  metadata: { prompt_version: null, schema_version: 'ai-v3-phase3-decision-v1' },
  clarification: { question: 'How urgent is the work?', missing_fields: ['urgency'], options: ['Low', 'Normal', 'High'] },
};
const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const userId = '22222222-2222-4222-8222-222222222222';
const conversationId = '44444444-4444-4444-8444-444444444444';
const timestamp = '2026-10-18T00:00:00Z';
const fieldStatus: AiTaskState['metadata']['field_status'] = {
  problem_description: 'unknown', category_ids: 'unknown', location_ref: 'unknown', budget_min_minor: 'unknown', budget_max_minor: 'unknown',
  currency: 'unknown', starts_at: 'unknown', ends_at: 'unknown', timezone: 'unknown', urgency: 'unknown', needs: 'unknown',
  require_schedule_overlap: 'unknown', verified_only: 'unknown',
};
const taskState: AiTaskState = {
  problem_description: null, category_ids: [], location_ref: null, budget_min_minor: null, budget_max_minor: null, currency: null,
  starts_at: null, ends_at: null, timezone: null, urgency: null, needs: [], require_schedule_overlap: false, verified_only: false,
  source_refs: [], metadata: { schema_version: 'ai-v3-task-v1', revision: 3, locale: 'en', field_status: fieldStatus,
    location: null, pending_clarification: null, location_authority: { status: 'unconfirmed', revision: 0 } },
};
const conversationPage = {
  data: {
    id: conversationId, state_revision: 3, task_state: taskState, created_at: timestamp, updated_at: timestamp,
    messages: [
      { id: userId, turn_id: userId, sequence_no: '1', role: 'user', text: 'I need help', response: null, status: 'completed', error_code: null, created_at: timestamp, finished_at: timestamp },
      { id, turn_id: userId, sequence_no: '2', role: 'assistant', text: null, response: clarification, status: null, error_code: null, created_at: timestamp, finished_at: timestamp },
    ], next_cursor: null,
  },
};

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('Mobile AI V3 rationale parameters on the protocol boundary', () => {
  it('accepts responses with template parameters and leaves them unchanged', () => {
    expect(parsePublicResponse(grounded)).toEqual(grounded);
  });

  it('still accepts older text-only rationales', () => {
    const legacy = copy(grounded);
    delete legacy.recommendations[0].rationales[0].facts;
    delete legacy.recommendations[0].rationales[0].need_description;
    expect(parsePublicResponse(legacy)).toEqual(legacy);
  });

  it('rejects unexpected fields and invalid template parameters', () => {
    const extra = copy(grounded);
    (extra.recommendations[0].rationales[0] as unknown as Record<string, unknown>).template = 'x';
    expect(() => parsePublicResponse(extra)).toThrow(AiV3ProtocolError);
    const empty = copy(grounded);
    empty.recommendations[0].rationales[0].facts = [];
    expect(() => parsePublicResponse(empty)).toThrow(AiV3ProtocolError);
    const badFact = copy(grounded);
    badFact.recommendations[0].rationales[0].facts = [{ path: '/service/title', value: '"x"', note: 'y' } as never];
    expect(() => parsePublicResponse(badFact)).toThrow(AiV3ProtocolError);
    const longPath = copy(grounded);
    longPath.recommendations[0].rationales[0].facts = [{ path: 'p'.repeat(81), value: 'x' }];
    expect(() => parsePublicResponse(longPath)).toThrow(AiV3ProtocolError);
    const tooMany = copy(grounded);
    tooMany.recommendations[0].rationales[0].facts = Array.from({ length: 9 }, () => ({ path: '/service/title', value: '"x"' }));
    expect(() => parsePublicResponse(tooMany)).toThrow(AiV3ProtocolError);
    const emptyNeed = copy(grounded);
    emptyNeed.recommendations[0].rationales[0].need_description = '';
    expect(() => parsePublicResponse(emptyNeed)).toThrow(AiV3ProtocolError);
  });

  it('shows protocol errors in the current language', async () => {
    const error = new AiV3ProtocolError('read');
    expect(error.message).toContain('could not be displayed safely');
    await i18n.changeLanguage('tr');
    expect(messageForError(error)).toBe(i18n.t('assistant.errors.protocol'));
    expect(messageForError(error)).not.toBe(error.message);
  });
});

describe('Mobile AI V3 current ordinary backend contract', () => {
  it('accepts every ordinary response status without weakening field validation', () => {
    expect(parsePublicResponse(clarification).status).toBe('clarification');
    for (const status of ['out_of_scope', 'unavailable'] as const) {
      const response = copy(clarification);
      response.status = status;
      response.clarification = null;
      response.next_action = 'manual_search';
      response.message = status === 'out_of_scope'
        ? 'I can help with local service requests in Türkiye.'
        : 'AI assistance is unavailable. You can use manual search.';
      expect(parsePublicResponse(response).status).toBe(status);
    }
    expect(parsePublicResponse(grounded).status).toBe('recommendations');
    const noMatch = copy(grounded);
    noMatch.status = 'no_match'; noMatch.recommendations = []; noMatch.next_action = 'manual_search';
    noMatch.message = 'No eligible match was found under the current confirmed constraints.';
    expect(parsePublicResponse(noMatch).status).toBe('no_match');
    const extra = copy(clarification) as unknown as Record<string, unknown>;
    extra.unexpected = true;
    expect(() => parsePublicResponse(extra)).toThrow(AiV3ProtocolError);
  });

  it('accepts and preserves location authority in task and response metadata', () => {
    expect(parseConversationPage(conversationPage).task_state.metadata.location_authority).toEqual({ status: 'unconfirmed', revision: 0 });
    expect(parsePublicResponse(grounded).metadata.location_authority).toEqual({ status: 'active', revision: 1 });
    const invalid = copy(grounded);
    invalid.metadata.location_authority = { status: 'pending', revision: 1 };
    expect(() => parsePublicResponse(invalid)).toThrow(AiV3ProtocolError);
    const invalidRevision = copy(conversationPage);
    invalidRevision.data.task_state.metadata.location_authority = { status: 'active', revision: 0 };
    expect(() => parseConversationPage(invalidRevision)).toThrow(AiV3ProtocolError);
  });

  it('requires confirmed resolved location state when authority is active', () => {
    const active = copy(conversationPage);
    active.data.task_state.location_ref = 'district:istanbul';
    active.data.task_state.metadata.location = { ref: 'district:istanbul', source: 'user_selected_coordinates', precision: 'user_point', source_id: null,
      latitude: 41.0082, longitude: 28.9784, country_code: 'TR', city: 'Istanbul', district: null };
    active.data.task_state.metadata.field_status.location_ref = 'user_confirmed';
    active.data.task_state.metadata.location_authority = { status: 'active', revision: 1 };
    expect(parseConversationPage(active).task_state.metadata.location_authority?.status).toBe('active');
    active.data.task_state.metadata.field_status.location_ref = 'inferred';
    expect(() => parseConversationPage(active)).toThrow(AiV3ProtocolError);
  });

  it('accepts current service descriptions, preserves legacy cards, and rejects malformed descriptions', () => {
    expect(parsePublicResponse(grounded)).toEqual(grounded);
    const legacy = copy(grounded);
    delete legacy.recommendations[0].service.description;
    expect(parsePublicResponse(legacy)).toEqual(legacy);
    const empty = copy(grounded);
    empty.recommendations[0].service.description = '   ';
    expect(() => parsePublicResponse(empty)).toThrow(AiV3ProtocolError);
  });

  it('accepts the current objective clarification and validates its allowed fields', () => {
    const response = copy(clarification);
    response.clarification = {
      question: 'Should I keep the current service objective and add details, or would you like to confirm a replacement in Search?',
      missing_fields: ['needs', 'problem_description'], options: [],
    };
    expect(parsePublicResponse(response)).toEqual(response);
    response.clarification.missing_fields = ['location_ref'];
    expect(() => parsePublicResponse(response)).toThrow(AiV3ProtocolError);
  });

  it('accepts ordinary history fields and rejects pricing-only history markers', () => {
    expect(parseConversationPage(conversationPage).messages).toHaveLength(2);
    const marked = copy(conversationPage);
    (marked.data.messages[1] as unknown as Record<string, unknown>).historical = true;
    (marked.data.messages[1] as unknown as Record<string, unknown>).authoritative = false;
    expect(() => parseConversationPage(marked)).toThrow(AiV3ProtocolError);
  });

  it('rejects conversation/task revision drift and accepts matching create, history and turn envelopes', () => {
    const created = copy(conversationPage);
    delete (created.data as unknown as Record<string, unknown>).messages;
    delete (created.data as unknown as Record<string, unknown>).next_cursor;
    expect(parseAiConversation(created).state_revision).toBe(3);
    expect(parseConversationPage(conversationPage).state_revision).toBe(3);
    expect(parseTurnResult({ data: { conversation_id: conversationId, turn_id: userId, status: 'completed', error_code: null, response: grounded } }).response).toEqual(grounded);
    const drift = copy(conversationPage);
    drift.data.state_revision = 4;
    expect(() => parseConversationPage(drift)).toThrow(AiV3ProtocolError);
  });
});

describe('Mobile AI V3 response text', () => {
  it('keeps the server text in English', () => {
    expect(replyText(grounded)).toBe(grounded.message);
    expect(rationaleText(recommendation.rationales[0], recommendation)).toBe(serverRationale);
    expect(caveatText(recommendation.caveats[0])).toBe(recommendation.caveats[0].message);
  });

  it('translates fixed texts and rationale templates in Turkish but keeps user text', async () => {
    await i18n.changeLanguage('tr');
    expect(replyText(clarification)).toBe(i18n.t('assistant.reply.clarification'));
    expect(questionText('How urgent is the work?')).toBe(i18n.t('assistant.questions.urgency'));
    expect(optionText('High')).toBe(i18n.t('assistant.options.high'));
    expect(caveatText(recommendation.caveats[0])).toBe(i18n.t('assistant.caveats.no_reviews'));
    const text = rationaleText(recommendation.rationales[0], recommendation);
    expect(text).not.toBe(serverRationale);
    expect(text).toContain('lavabo sızdırıyor');
    expect(text).toContain('"Sink repair"');
  });

  it('shows unknown server text as sent', async () => {
    await i18n.changeLanguage('tr');
    expect(questionText('Which floor is the flat on?')).toBe('Which floor is the flat on?');
    expect(optionText('Maybe')).toBe('Maybe');
    const unknownFact = { ...recommendation.rationales[0], facts: [{ path: '/provider/new_fact', value: '1' }] };
    expect(rationaleText(unknownFact, recommendation)).toBe(serverRationale);
  });
});

describe('Mobile assistant schedule errors', () => {
  function scheduleError(...args: Parameters<typeof assistantSchedule>) {
    try { assistantSchedule(...args); } catch (error) { return error; }
    throw new Error('Expected the schedule to be rejected.');
  }

  it('shows the schedule validation message in the current language', async () => {
    const error = scheduleError('2026-11-01', '01:15', '02:30', 'America/New_York');
    expect(userMessageText(scheduleErrorMessage(error))).toBe((error as Error).message);
    await i18n.changeLanguage('tr');
    expect(userMessageText(scheduleErrorMessage(error))).toBe(i18n.t('assistant.schedule.ambiguous'));
    expect(userMessageText(scheduleErrorMessage(new Error('Something else')))).toBe(i18n.t('assistant.mobile.scheduleCheck'));
  });
});
