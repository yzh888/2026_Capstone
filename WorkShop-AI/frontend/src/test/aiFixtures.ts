import type { AiConversation, AiMessage, ConversationPage, TurnResult } from '../types/aiV3';
export const id = '11111111-1111-4111-8111-111111111111', turn = '22222222-2222-4222-8222-222222222222';
export const conversation: AiConversation = { id, state_revision: 0, created_at: '2026-10-18T00:00:00Z', updated_at: '2026-10-18T00:00:00Z', task_state: {
  problem_description: null, category_ids: [], location_ref: null, budget_min_minor: null, budget_max_minor: null, currency: null, starts_at: null, ends_at: null, timezone: null, urgency: null, needs: [], require_schedule_overlap: false, verified_only: false, source_refs: [],
  metadata: { schema_version: 'ai-v3-task-v1', revision: 0, locale: null, field_status: { problem_description: 'unknown', category_ids: 'unknown', location_ref: 'unknown', budget_min_minor: 'unknown', budget_max_minor: 'unknown', currency: 'unknown', starts_at: 'unknown', ends_at: 'unknown', timezone: 'unknown', urgency: 'unknown', needs: 'unknown', require_schedule_overlap: 'unknown', verified_only: 'unknown' }, location: null, pending_clarification: null },
} };
export const origin: AiMessage = { id: turn, turn_id: turn, sequence_no: '1', role: 'user', text: 'Need cleaning', response: null, status: 'completed', error_code: null, created_at: conversation.created_at, finished_at: conversation.created_at };
export const result: TurnResult = { conversation_id: id, turn_id: turn, status: 'completed', error_code: null, response: null };
export const page = (messages: AiMessage[] = [origin], next: string | null = null): ConversationPage => ({ ...conversation, state_revision: 1, task_state: { ...conversation.task_state, metadata: { ...conversation.task_state.metadata, revision: 1 } }, messages, next_cursor: next });
