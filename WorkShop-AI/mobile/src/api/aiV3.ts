import { aiRequest } from './aiRequest';
import { apiClient } from './client';
import { parseAiConversation, parseConversationPage, parseTurnResult } from './aiV3Protocol';
import type { CreateConversationInput, SubmitMessageInput } from '../types/aiV3';
const pathFor = (id: string) => `/ai-v3/conversations/${encodeURIComponent(id)}`;
export const aiV3Api = {
  async create(input: CreateConversationInput, signal?: AbortSignal) {
    const body = { client_request_id: input.client_request_id, locale: input.locale ?? null, timezone: input.timezone ?? null };
    return parseAiConversation(await aiRequest(signal, activeSignal => apiClient.post<unknown>('/ai-v3/conversations', { body, signal: activeSignal })));
  },
  async get(id: string, query: { cursor?: string; turn_id?: string; limit?: number } = {}, signal?: AbortSignal) {
    return parseConversationPage(await aiRequest(signal, activeSignal => apiClient.getFresh<unknown>(pathFor(id), { query: { ...query, limit: query.limit ?? 100 }, signal: activeSignal })));
  },
  async submit(id: string, input: SubmitMessageInput, signal?: AbortSignal) {
    const c = input.context;
    const context = c == null ? null : {
      category_id: c.category_id, location: c.location == null ? c.location : {
        location_id: c.location.location_id, latitude: c.location.latitude, longitude: c.location.longitude,
        label: c.location.label, precision: c.location.precision,
      },
      budget_min_minor: c.budget_min_minor, budget_max_minor: c.budget_max_minor, currency: c.currency,
      starts_at: c.starts_at, ends_at: c.ends_at, timezone: c.timezone,
    };
    const body = { client_request_id: input.client_request_id, expected_revision: input.expected_revision, text: input.text, context };
    return parseTurnResult(await aiRequest(signal, activeSignal => apiClient.post<unknown>(`${pathFor(id)}/messages`, { body, signal: activeSignal })));
  },
  remove(id: string, signal?: AbortSignal) { return aiRequest(signal, activeSignal => apiClient.delete<void>(pathFor(id), { signal: activeSignal })); },
};
