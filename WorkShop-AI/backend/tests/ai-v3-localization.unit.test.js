const { outputLanguage } = require('../src/ai-v3/llm/output-language');
const { systemInstructions, AI_V3_PROMPT_VERSION } = require('../src/ai-v3/llm/system-instructions');
const { mapResponse, caveatMessages } = require('../src/ai-v3/services/response-mapper');
const { publicResponseSchema } = require('../src/ai-v3/schemas/public-response.schema');

const ID = '11111111-1111-4111-8111-111111111111';
const EVIDENCE = ['22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333'];
const state = { metadata: { revision: 2 } };

function groundedItem() {
  return {
    provider: { provider_id: ID, business_name: 'Usta Ltd', experience_years: 4, verification_status: 'verified', rating_average: 0, rating_count: 0 },
    service: { service_id: ID, title: 'Lavabo tamiri', category_id: ID, category_name: 'Plumbing', category_slug: 'plumbing', price_minor: '150000', currency: 'TRY' },
    candidate: { service_area: { area_id: ID, location_id: ID, city: 'Istanbul', district: null, country_code: 'TR', distance_km: 2, radius_km: 10, coverage: true, distance_basis: 'service_area_centre', location_precision: 'user_point' } },
    availability: null,
    selection: { caveat_codes: [] },
    rationales: [{ need: { id: 'basic_service', description: 'lavabo sızdırıyor' }, relation: 'possible_fit', facts: [
      { id: EVIDENCE[0], fact_path: '/service/title', fact_value: 'Lavabo tamiri' },
      { id: EVIDENCE[1], fact_path: '/service/price_minor', fact_value: '150000' },
    ] }],
    evidence_ids: EVIDENCE, observed_at: '2026-10-18T00:00:00Z', expires_at: '2026-10-19T00:00:00Z',
  };
}

describe('AI V3 output language', () => {
  test('maps the stored conversation locale to a supported language', () => {
    expect(outputLanguage('tr-TR')).toEqual({ code: 'tr', name: 'Turkish' });
    expect(outputLanguage('en-GB')).toEqual({ code: 'en', name: 'English' });
  });

  test('defaults to English when the locale is absent, unsupported or invalid', () => {
    expect(outputLanguage(null)).toEqual({ code: 'en', name: 'English' });
    expect(outputLanguage('de-DE')).toEqual({ code: 'en', name: 'English' });
    expect(outputLanguage('not a locale!')).toEqual({ code: 'en', name: 'English' });
  });

  test('system instructions name the output language and keep closed values untranslated', () => {
    expect(systemInstructions).toContain('server_context.output_language');
    expect(systemInstructions).toMatch(/option values.*stay exactly as defined in English/);
    expect(systemInstructions).toMatch(/Never translate or paraphrase user wording/);
    expect(AI_V3_PROMPT_VERSION).toBe('ai-v3-phase4-prompt-v6-objective-v1');
  });
});

describe('AI V3 public response localization codes', () => {
  test('rationales carry fact parameters and the need description beside the English text', () => {
    const response = mapResponse({ status: 'recommendations' }, { taskRevision: 2, searchComplete: true, selected: [groundedItem()] }, state, AI_V3_PROMPT_VERSION);
    const [rationale] = response.recommendations[0].rationales;
    expect(rationale.facts).toEqual([
      { path: '/service/title', value: '"Lavabo tamiri"' },
      { path: '/service/price_minor', value: '150000' },
    ]);
    expect(rationale.need_description).toBe('lavabo sızdırıyor');
    expect(rationale.relation).toBe('possible_fit');
    expect(rationale.text).toBe('The listing title is "Lavabo tamiri"; The reference listing price in minor units is 150000 TRY; request a quote. This may fit your stated need: lavabo sızdırıyor');
    expect(response.recommendations[0].caveats).toContainEqual({ code: 'no_reviews', message: caveatMessages.no_reviews });
  });

  test('older stored rationales without template parameters still validate', () => {
    const response = mapResponse({ status: 'recommendations' }, { taskRevision: 2, searchComplete: true, selected: [groundedItem()] }, state, AI_V3_PROMPT_VERSION);
    const { facts: _facts, need_description: _need, ...legacy } = response.recommendations[0].rationales[0];
    const stored = { ...response, recommendations: [{ ...response.recommendations[0], rationales: [legacy] }] };
    expect(publicResponseSchema.safeParse(stored).success).toBe(true);
  });

  test('clarification protocol values stay in English for every locale', () => {
    const clarification = { question: 'How urgent is the work?', missing_fields: ['urgency'], options: ['Low', 'Normal', 'High'] };
    const response = mapResponse({ status: 'clarification', clarification }, null, state, AI_V3_PROMPT_VERSION);
    expect(response).toMatchObject({ message: 'Please answer the task question to continue.', clarification, next_action: 'answer_clarification' });
  });
});
