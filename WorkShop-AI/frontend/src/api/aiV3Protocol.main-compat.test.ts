import { describe, expect, it, vi } from 'vitest';
import { parseAiConversation, parseConversationPage, parsePublicResponse, AiV3ProtocolError } from './aiV3Protocol';
import { parseAiConversation as mobileCreate, parseConversationPage as mobilePage, parsePublicResponse as mobilePublic } from '../../../mobile/src/api/aiV3Protocol';
import { conversation, id, page } from '../test/aiFixtures';
import type { GroundedResponse } from '../types/aiV3';
// Mobile's i18n saves the language with expo-secure-store (React Native), which cannot load under Vitest.
vi.mock('../../../mobile/src/i18n/languageStorage', () => ({ LANGUAGE_STORAGE_KEY: 'test', readSavedLanguage: vi.fn(async () => null), saveLanguage: vi.fn(async () => undefined) }));
for (const [name, create, read] of [['Web', parseAiConversation, parseConversationPage], ['Mobile', mobileCreate, mobilePage]] as const) {
  describe(`${name} response boundary`, () => {
    it('accepts current envelopes without changing their facts', () => {
      expect(create({ data: conversation })).toEqual(conversation); expect(read({ data: page() })).toEqual(page());
    });
    it('rejects unexpected internal fields and invalid sequence numbers', () => {
      expect(() => create({ data: { ...conversation, internal_reasoning: 'private' } })).toThrow();
      const value = page(); value.messages[0] = { ...value.messages[0], sequence_no: '1.5' }; expect(() => read({ data: value })).toThrow();
    });
  });
}
it('gives protocol errors a safe message', () => expect(new AiV3ProtocolError('read').message).not.toContain('stack'));

const evidence = '33333333-3333-4333-8333-333333333333';
const grounded: GroundedResponse = {
  status: 'recommendations', clarification: null, message: 'Grounded provider options for your task. Reference prices require a quote.',
  task_revision: 1, next_action: 'contact_provider', coverage: { basis: 'eligible_database_subset', search_complete: false },
  caveats: [{ code: 'incomplete_candidate_set', message: 'These options use a bounded eligible database subset, not all possible providers.' }],
  metadata: { schema_version: 'ai-v3-phase4-decision-v1', prompt_version: null },
  recommendations: [{
    provider_id: id, service_id: id, rank: 1, business_name: 'Usta Ltd', experience_years: 3, verification_status: 'verified',
    rating: { average: null, count: 0, label: 'No ratings yet' },
    service: { title: 'Sink repair', category: { id, name: 'Plumbing', slug: 'plumbing' }, reference_price: { minor: '150000', currency: 'TRY', semantics: 'reference' } },
    coverage: { city: 'Istanbul', district: null, country_code: 'TR', distance_km: 2, radius_km: 10, coverage: true, distance_basis: 'service_area_centre', location_precision: 'user_point' },
    availability: null,
    rationales: [{ need_id: 'basic_service', relation: 'possible_fit', evidence_ids: [evidence], text: 'The listing title is "Sink repair". This may fit your stated need: lavabo sızdırıyor',
      facts: [{ path: '/service/title', value: '"Sink repair"' }], need_description: 'lavabo sızdırıyor' }],
    caveats: [{ code: 'no_reviews', message: 'No ratings yet; review text or sentiment was not inspected.' }],
    evidence_ids: [evidence], observed_at: conversation.created_at, expires_at: conversation.created_at,
  }],
};
for (const [name, parsePublic] of [['Web', parsePublicResponse], ['Mobile', mobilePublic]] as const) {
  describe(`${name} rationale template parameters`, () => {
    it('accepts the new optional fields and the older text-only shape', () => {
      expect(parsePublic(grounded)).toEqual(grounded);
      const legacy = structuredClone(grounded);
      delete legacy.recommendations[0].rationales[0].facts; delete legacy.recommendations[0].rationales[0].need_description;
      expect(parsePublic(legacy)).toEqual(legacy);
    });
    it('rejects invalid facts and need descriptions', () => {
      const empty = structuredClone(grounded); empty.recommendations[0].rationales[0].facts = [];
      expect(() => parsePublic(empty)).toThrow();
      const extra = structuredClone(grounded); extra.recommendations[0].rationales[0].facts = [{ path: '/service/title', value: '"x"', note: 'y' } as never];
      expect(() => parsePublic(extra)).toThrow();
      const tooMany = structuredClone(grounded); tooMany.recommendations[0].rationales[0].facts = Array.from({ length: 9 }, () => ({ path: '/service/title', value: '"x"' }));
      expect(() => parsePublic(tooMany)).toThrow();
      const blankNeed = structuredClone(grounded); blankNeed.recommendations[0].rationales[0].need_description = '';
      expect(() => parsePublic(blankNeed)).toThrow();
    });
  });
}
