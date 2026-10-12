import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiRequest, cachedApiRead } from './client';
import { supportApi } from './support';
vi.mock('./client', async (original) => ({ ...await original<typeof import('./client')>(), apiRequest: vi.fn(), cachedApiRead: vi.fn() }));
const api = vi.mocked(apiRequest);
const page = (messages: { id: string }[], current: number, totalPages: number) => ({ messages, pagination: { page: current, limit: 30, total: totalPages * 30, totalPages } });
beforeEach(() => vi.resetAllMocks());
describe('existing REST message pagination', () => {
  it('opens the newest page instead of showing only the oldest messages', async () => {
    api.mockResolvedValueOnce(page([{ id: 'old' }], 1, 3)).mockResolvedValueOnce(page([{ id: 'latest' }], 3, 3));
    const result = await supportApi.messages('c');
    expect(result.messages).toEqual([{ id: 'latest' }]);
    expect(result.oldestPage).toBe(3);
    expect(api.mock.calls.map(([path]) => path)).toEqual(['/conversations/c/messages?page=1&limit=30', '/conversations/c/messages?page=3&limit=30']);
    expect(api.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
  });
  it('loads every new page since the last refresh', async () => {
    api.mockResolvedValueOnce(page([{ id: 'a' }], 2, 4)).mockResolvedValueOnce(page([{ id: 'b' }], 3, 4)).mockResolvedValueOnce(page([{ id: 'c' }], 4, 4));
    const result = await supportApi.messages('c', { fromPage: 2 });
    expect(result.messages.map((m) => m.id)).toEqual(['a', 'b', 'c']);
    expect(result.lastPage).toBe(4);
  });
  it('loads a requested older page without fetching every message', async () => {
    api.mockResolvedValueOnce(page([{ id: 'older' }], 2, 4));
    const result = await supportApi.messages('c', { beforePage: 2 });
    expect(result.oldestPage).toBe(2); expect(api).toHaveBeenCalledTimes(1);
  });
  it('reads all conversation pages, deduplicating moving page boundaries', async () => {
    vi.mocked(cachedApiRead).mockResolvedValueOnce({ conversations: [{ id: 'a' }], pagination: { totalPages: 3 } })
      .mockResolvedValueOnce({ conversations: [{ id: 'a' }, { id: 'b' }], pagination: { totalPages: 3 } })
      .mockResolvedValueOnce({ conversations: [{ id: 'c' }], pagination: { totalPages: 3 } });
    expect((await supportApi.listAll()).map((c) => c.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('unread message notifications', () => {
  it('reads every unread page and keeps only conversation message notifications', async () => {
    vi.mocked(cachedApiRead)
      .mockResolvedValueOnce({ notifications: [
        { id: 'n1', type: 'message_received', metadata: { conversationId: 'c1' } },
        { id: 'n2', type: 'quote_received', metadata: { conversationId: 'c2' } },
      ], pagination: { page: 1, limit: 100, total: 3, totalPages: 2 } })
      .mockResolvedValueOnce({ notifications: [
        { id: 'n3', type: 'message_received', metadata: { conversationId: 'c3' } },
      ], pagination: { page: 2, limit: 100, total: 3, totalPages: 2 } });

    expect((await supportApi.unreadMessageNotifications()).map((notification) => notification.id)).toEqual(['n1', 'n3']);
    expect(vi.mocked(cachedApiRead).mock.calls.map(([path]) => path)).toEqual([
      '/notifications?unread=true&page=1&limit=100',
      '/notifications?unread=true&page=2&limit=100',
    ]);
  });

  it('marks one notification read through the existing endpoint', async () => {
    api.mockResolvedValueOnce({ notification: { id: 'n1' } });
    await supportApi.markNotificationRead('n1');
    expect(api).toHaveBeenCalledWith('/notifications/n1/read', { method: 'PATCH' });
  });
});
