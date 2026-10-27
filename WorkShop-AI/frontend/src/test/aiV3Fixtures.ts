import type { AiConversation, AiMessage, AiRecommendation, AiTaskState, ConversationPage, PublicResponse, TaskField, TurnResult } from '../types/aiV3';
export const conversationId = '11111111-1111-4111-8111-111111111111';
export const turnId = '22222222-2222-4222-8222-222222222222';
const fields: TaskField[] = ['problem_description','category_ids','location_ref','budget_min_minor','budget_max_minor','currency','starts_at','ends_at','timezone','urgency','needs','require_schedule_overlap','verified_only'];
const evidenceObservedAt = new Date().toISOString(), evidenceExpiresAt = new Date(Date.now() + 300_000).toISOString();
export const task: AiTaskState = {
  problem_description: null, category_ids: [], location_ref: null, budget_min_minor: null, budget_max_minor: null, currency: null,
  starts_at: null, ends_at: null, timezone: null, urgency: null, needs: [], require_schedule_overlap: false, verified_only: false, source_refs: [],
  metadata: { schema_version: 'ai-v3-task-v1', revision: 0, locale: 'en-AU', field_status: Object.fromEntries(fields.map(f=>[f,'unknown'])) as AiTaskState['metadata']['field_status'], location: null, pending_clarification: null },
};
export const conversation: AiConversation = { id: conversationId, state_revision: 0, task_state: task, created_at: '2026-10-07T00:00:00Z', updated_at: '2026-10-07T00:00:00Z' };
export const clarification: PublicResponse = { status: 'clarification', clarification: { question: 'Is the leak coming from a tap or from the drain?', missing_fields: ['category_ids','problem_description'], options: ['Tap','Drain','Not sure'] }, message: 'Please answer the task question to continue.', next_action: 'answer_clarification', task_revision: 7, metadata: { schema_version: 'ai-v3-phase3-decision-v1', prompt_version: null } };
export function responseFor(status: 'unavailable' | 'out_of_scope'): PublicResponse {
  return { status, clarification: null, message: status === 'unavailable' ? 'AI assistance is unavailable. You can use manual search.' : 'I can help with local service requests in Türkiye.', next_action: 'manual_search', task_revision: 7, metadata: { schema_version: 'ai-v3-phase3-decision-v1', prompt_version: null } };
}
export function recommendation(name = 'Ada Plumbing', rank = 1): AiRecommendation {
  return { provider_id: `33333333-3333-4333-8333-${String(rank).padStart(12,'0')}`, service_id: `44444444-4444-4444-8444-${String(rank).padStart(12,'0')}`, rank, business_name: name, experience_years: 8, verification_status: 'verified',
    rating: { average: null, count: 0, label: 'No ratings yet' },
    service: { title: name+' sink repair', category: { id: '55555555-5555-4555-8555-555555555555', name: 'Plumbing', slug: 'plumbing' }, reference_price: { minor: '900719925474099301', currency: 'TRY', semantics: 'reference' } },
    coverage: { city: 'Istanbul', district: null, country_code: 'TR', distance_km: 2.5, radius_km: 10, coverage: true, distance_basis: 'service_area_centre', location_precision: 'area_centre' },
    availability: { starts_at: '2026-10-08T09:00:00+03:00', ends_at: '2026-10-08T10:00:00+03:00', timezone: 'Europe/Istanbul', published_overlap_minutes: 60, free_overlap_minutes: 30, status: 'published_overlap', reservation_guaranteed: false },
    rationales: [{ need_id: 'sink', relation: 'possible_fit', evidence_ids: ['66666666-6666-4666-8666-666666666666'], text: 'Listing reports sink repairs. This may fit your stated need.' }],
    caveats: [{ code: 'reference_price_only', message: 'Listing prices are reference prices, not final job costs.' }, { code: 'availability_not_reserved', message: 'Observed schedule overlap is not a booking or reservation guarantee.' }],
    evidence_ids: ['66666666-6666-4666-8666-666666666666'], observed_at: evidenceObservedAt, expires_at: evidenceExpiresAt };
}
export function grounded(cards: AiRecommendation[] = [recommendation()]): PublicResponse {
  return { status: cards.length ? 'recommendations' : 'no_match', clarification: null, recommendations: cards, message: cards.length ? 'Grounded provider options for your task. Reference prices require a quote.' : 'No eligible match was found under the current confirmed constraints.', next_action: cards.length ? 'contact_provider' : 'manual_search', task_revision: 7, coverage: { basis: 'eligible_database_subset', search_complete: true }, caveats: [], metadata: { prompt_version: null, schema_version: 'ai-v3-phase4-decision-v1', location_authority: { status: 'active', revision: 1 } } };
}
export function messages(response: PublicResponse = clarification, status: AiMessage['status'] = 'completed'): AiMessage[] {
  const user: AiMessage = { id: turnId, turn_id: turnId, sequence_no: '1', role: 'user', text: 'The sink leaks', response: null, status, error_code: null, created_at: conversation.created_at, finished_at: null };
  return status === 'completed' ? [user, { ...user, id: '77777777-7777-4777-8777-777777777777', sequence_no: '2', role: 'assistant', text: null, response, status: null }] : [user];
}
export function page(response: PublicResponse = clarification, status: AiMessage['status'] = 'completed'): ConversationPage {
  const ref = 'loc:synthetic-saved-server-reference';
  return { ...conversation, state_revision: 7, task_state: { ...task, location_ref: ref,
    metadata: { ...task.metadata, revision: 7, location_authority: { status: 'active', revision: 1 },
      field_status: { ...task.metadata.field_status, location_ref: 'user_confirmed' },
      location: { ref, source: 'database_location', source_id: '88888888-8888-4888-8888-888888888888', precision: 'area_centre',
        latitude: 0, longitude: 0, country_code: 'TR', city: 'Istanbul', district: 'Kadıköy' } } },
    messages: messages(response,status), next_cursor: null };
}
export function turn(response: PublicResponse = clarification): TurnResult { return { conversation_id: conversationId, turn_id: turnId, status: 'completed', error_code: null, response }; }
