import { AiV3ProtocolError, parsePublicResponse } from '../aiV3Protocol';
import i18n from '../../i18n';
import { messageForError, userMessageText } from '../../utils/errors';
import { assistantSchedule } from '../../utils/assistantSchedule';
import { caveatText, optionText, questionText, rationaleText, replyText, scheduleErrorMessage } from '../../components/assistant/responseText';
import type { AiRecommendation, GroundedResponse, TaskResponse } from '../../types/aiV3';

const id = '11111111-1111-4111-8111-111111111111';
const evidence = '33333333-3333-4333-8333-333333333333';
const serverRationale = 'The listing title is "Sink repair"; The reference listing price in minor units is 150000 TRY; request a quote. This may fit your stated need: lavabo sızdırıyor';
const recommendation: AiRecommendation = {
  provider_id: id, service_id: id, rank: 1, business_name: 'Usta Ltd', experience_years: 3, verification_status: 'verified',
  rating: { average: null, count: 0, label: 'No ratings yet' },
  service: { title: 'Sink repair', category: { id, name: 'Plumbing', slug: 'plumbing' }, reference_price: { minor: '150000', currency: 'TRY', semantics: 'reference' } },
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
  metadata: { schema_version: 'ai-v3-phase4-decision-v1', prompt_version: null },
};
const clarification: TaskResponse = {
  status: 'clarification', message: 'Please answer the task question to continue.', next_action: 'answer_clarification', task_revision: 1,
  metadata: { prompt_version: null, schema_version: 'ai-v3-phase3-decision-v1' },
  clarification: { question: 'How urgent is the work?', missing_fields: ['urgency'], options: ['Low', 'Normal', 'High'] },
};
const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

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
