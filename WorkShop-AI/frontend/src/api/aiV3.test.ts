import { beforeEach, expect, it, vi } from 'vitest';
import { apiRequest } from './client';
import { aiV3Api } from './aiV3';
import { conversation, conversationId, page, turn, turnId } from '../test/aiV3Fixtures';
import type { SubmitMessageInput } from '../types/aiV3';
vi.mock('./client', () => ({ apiRequest: vi.fn() }));
beforeEach(() => vi.resetAllMocks());
it('serializes only the optional explicit user-owned objective operation and preserves its request identity', async () => {
  vi.mocked(apiRequest).mockResolvedValue({ data: turn() });
  const input: SubmitMessageInput = { client_request_id: turnId, expected_revision: 7, text: 'repair a kitchen tap',
    context: { objective_change: { action: 'replace', need_id: 'basic_service', description: 'repair a kitchen tap' } } };
  await aiV3Api.submit(conversationId, input);
  const body = JSON.parse(vi.mocked(apiRequest).mock.calls[0][1]!.body as string);
  expect(body).toEqual(input);
  expect(body.context.objective_change).toEqual(input.context!.objective_change);
});
it('authenticates creation and unwraps data without sending caller-owned state', async () => {
  vi.mocked(apiRequest).mockResolvedValue({ data: conversation });
  const input = { client_request_id: crypto.randomUUID(), locale: 'en-AU', user_id: 'forged', history: [] };
  expect(await aiV3Api.create(input)).toEqual(conversation);
  expect(apiRequest).toHaveBeenCalledWith('/ai-v3/conversations', expect.objectContaining({ method: 'POST' }), true);
  expect(JSON.parse(vi.mocked(apiRequest).mock.calls[0][1]!.body as string)).toEqual({ client_request_id: input.client_request_id, locale: 'en-AU', timezone: null });
});
it('authenticates fresh reads with cursor and turn filter and unwraps the page', async () => {
  const signal = new AbortController().signal; vi.mocked(apiRequest).mockResolvedValue({ data: page() });
  expect(await aiV3Api.get(conversationId, { cursor: '2', turn_id: turnId }, signal)).toEqual(page());
  expect(apiRequest).toHaveBeenCalledWith(expect.stringContaining(`turn_id=${turnId}`), { signal }, true);
  await aiV3Api.get(conversationId); expect(vi.mocked(apiRequest).mock.calls[1][1]?.signal).toBeInstanceOf(AbortSignal);
});
it.each(['completed','processing'] as const)('unwraps a 200/202 %s result with the exact submit payload', async status => {
  const result = { ...turn(), status, response: status === 'processing' ? null : turn().response };
  vi.mocked(apiRequest).mockResolvedValue({ data: result });
  const input = { client_request_id: crypto.randomUUID(), expected_revision: 7, text: 'Tap', context: { location: { latitude: 41, longitude: 29, label: 'Istanbul', precision: 'area_centre', secret: true }, task_state: {} }, user_id: 'forged', history: [], task_state: {} };
  expect(await aiV3Api.submit(conversationId, input as SubmitMessageInput)).toEqual(result);
  const body = JSON.parse(vi.mocked(apiRequest).mock.calls[0][1]!.body as string);
  expect(body).toEqual({ client_request_id: input.client_request_id, expected_revision: 7, text: 'Tap', context: { location: { latitude: 41, longitude: 29, label: 'Istanbul', precision: 'area_centre' } } });
  expect(apiRequest).toHaveBeenCalledWith(`/ai-v3/conversations/${conversationId}/messages`, expect.objectContaining({ method: 'POST' }), true);
});
it('deletes with authentication and accepts 204 without an envelope', async () => {
  vi.mocked(apiRequest).mockResolvedValue(undefined); expect(await aiV3Api.remove(conversationId)).toBeUndefined();
  expect(apiRequest).toHaveBeenCalledWith(`/ai-v3/conversations/${conversationId}`, expect.objectContaining({ method: 'DELETE' }), true);
});
it('propagates backend failures instead of falling back', async () => {
  const error = new Error('Unavailable'); vi.mocked(apiRequest).mockRejectedValue(error);
  await expect(aiV3Api.get(conversationId)).rejects.toBe(error);
});
