import { aiRequest } from './aiRequest';
import { apiRequest } from './client';
import { parseAiConversation, parseConversationPage, parseTurnResult } from './aiV3Protocol';
import type { CreateConversationInput, SubmitMessageInput } from '../types/aiV3';

const pathFor = (id: string) => `/ai-v3/conversations/${encodeURIComponent(id)}`;
export const aiV3Api = {
  async create(input: CreateConversationInput, signal?: AbortSignal) {
    const body = { client_request_id: input.client_request_id, locale: input.locale ?? null, timezone: input.timezone ?? null };
    return parseAiConversation(await aiRequest(signal, activeSignal => apiRequest<unknown>('/ai-v3/conversations', { method: 'POST', body: JSON.stringify(body), signal: activeSignal }, true)));
  },
  async get(id: string, query: { cursor?: string; turn_id?: string; limit?: number } = {}, signal = new AbortController().signal) {
    const params = new URLSearchParams({ limit: String(query.limit ?? 100) });
    if (query.cursor) params.set('cursor', query.cursor);
    if (query.turn_id) params.set('turn_id', query.turn_id);
    return parseConversationPage(await aiRequest(signal, activeSignal => apiRequest<unknown>(`${pathFor(id)}?${params}`, { signal: activeSignal }, true)));
  },
  async submit(id: string, input: SubmitMessageInput, signal?: AbortSignal) {
    // Select allowed fields rather than serializing a caller's arbitrary object.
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
    return parseTurnResult(await aiRequest(signal, activeSignal => apiRequest<unknown>(`${pathFor(id)}/messages`, { method: 'POST', body: JSON.stringify(body), signal: activeSignal }, true)));
  },
  remove(id: string, signal?: AbortSignal) { return aiRequest(signal, activeSignal => apiRequest<void>(pathFor(id), { method: 'DELETE', signal: activeSignal }, true)); },
};
