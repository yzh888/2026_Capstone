import { apiRequest, cachedApiRead, ApiError } from './client';
import type { Conversation, Message, Notification, Pagination } from '../types/api';

// Message bodies always bypass the page cache; participant lists share short-lived reads.
const fresh = (signal?: AbortSignal) => ({ signal: signal ?? new AbortController().signal });
async function list(page = 1, signal?: AbortSignal, force = false) {
  return cachedApiRead<{ conversations: Conversation[]; pagination: Pagination }>(`/conversations?page=${page}&limit=20`, signal, force);
}
async function listAll(signal?: AbortSignal, force = false) {
  const items = new Map<string, Conversation>();
  for (let page = 1; ; page++) {
    const result = await list(page, signal, force);
    result.conversations.forEach((item) => items.set(item.id, item));
    if (signal?.aborted || page >= result.pagination.totalPages) break;
  }
  return [...items.values()];
}
async function messagePage(id: string, page: number, signal?: AbortSignal) {
  return apiRequest<{ messages: Message[]; pagination: Pagination }>(`/conversations/${id}/messages?page=${page}&limit=30`, fresh(signal));
}
async function notificationPage(page: number, signal?: AbortSignal, force = false) {
  return cachedApiRead<{ notifications: Notification[]; pagination: Pagination }>(`/notifications?unread=true&page=${page}&limit=100`, signal, force);
}
export const supportApi = {
  list,
  listAll,
  // Used only to display existing participant metadata, never to decide whether to create.
  async get(id: string, signal?: AbortSignal) {
    const conversations = await listAll(signal);
    const conversation = conversations.find((item) => item.id === id);
    if (!conversation) throw new ApiError('This conversation is unavailable or you do not have access.', 403, 'FORBIDDEN', undefined);
    return { conversation };
  },
  async messages(id: string, options: { beforePage?: number; fromPage?: number } = {}, signal?: AbortSignal) {
    if (options.beforePage) {
      const result = await messagePage(id, options.beforePage, signal);
      return { messages: result.messages, oldestPage: options.beforePage, lastPage: options.beforePage };
    }
    // Existing endpoint is oldest-first. Read pagination before selecting the newest page.
    const first = await messagePage(id, options.fromPage || 1, signal);
    let page = options.fromPage || Math.max(1, first.pagination.totalPages);
    const oldestPage = page;
    const messages: Message[] = [];
    let result = page === (options.fromPage || 1) ? first : await messagePage(id, page, signal);
    messages.push(...result.messages);
    while (!signal?.aborted && page < result.pagination.totalPages) {
      result = await messagePage(id, ++page, signal);
      messages.push(...result.messages);
    }
    return { messages, oldestPage, lastPage: page };
  },
  createConversation(providerId: string, serviceRequestId?: string, signal?: AbortSignal) {
    return apiRequest<{ conversation: Conversation }>('/conversations', {
      method: 'POST', signal, body: JSON.stringify({ providerId, ...(serviceRequestId ? { serviceRequestId } : {}) }),
    });
  },
  sendMessage(conversationId: string, body: string) {
    return apiRequest<{ message: Message }>(`/conversations/${conversationId}/messages`, {
      method: 'POST', body: JSON.stringify({ body }),
    });
  },
  async unreadMessageNotifications(signal?: AbortSignal, force = false) {
    const notifications: Notification[] = [];
    for (let page = 1; ; page++) {
      const result = await notificationPage(page, signal, force);
      notifications.push(...result.notifications.filter((notification) =>
        notification.type === 'message_received'
        && typeof notification.metadata?.conversationId === 'string'));
      if (signal?.aborted || page >= result.pagination.totalPages) break;
    }
    return notifications;
  },
  markNotificationRead(id: string) {
    return apiRequest<{ notification: Notification }>(`/notifications/${id}/read`, { method: 'PATCH' });
  },
};
