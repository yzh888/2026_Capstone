import { apiClient } from '@/src/api/client';
import type { Pagination } from '@/src/types/search';

export interface Conversation {
  id: string;
  customerId: string;
  customerDisplayName?: string;
  providerId: string;
  serviceRequestId: string | null;
  bookingId: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface Message {
  id: string;
  conversationId: string;
  senderId: string;
  body: string;
  sentAt: string;
  readAt: string | null;
}
export interface Notification {
  id: string;
  type: string;
  title: string;
  body: string;
  metadata: {
    conversationId?: string;
    requestId?: string;
    quoteId?: string;
    bookingId?: string;
    referenceRequestId?: string;
    /** Values the server used to write the body, so the app can show it in the current language. */
    params?: Record<string, unknown>;
    [key: string]: unknown;
  } | null;
  readAt: string | null;
  createdAt: string;
}
interface ConversationsResponse { conversations: Conversation[]; pagination: Pagination }
interface MessagesResponse { messages: Message[]; pagination: Pagination }
interface NotificationsResponse { notifications: Notification[]; pagination: Pagination }

async function allConversations(signal?: AbortSignal) {
  const items: Conversation[] = [];
  for (let page = 1; ; page += 1) {
    const result = await apiClient.getFresh<ConversationsResponse>('/conversations', {
      query: { page, limit: 100, sort: 'recent' },
      signal,
    });
    items.push(...result.conversations);
    if (page >= result.pagination.totalPages) return items;
  }
}

async function allNotifications(unread?: boolean, signal?: AbortSignal) {
  const items: Notification[] = [];
  for (let page = 1; ; page += 1) {
    const result = await apiClient.getFresh<NotificationsResponse>('/notifications', {
      query: { page, limit: 100, unread },
      signal,
    });
    items.push(...result.notifications);
    if (page >= result.pagination.totalPages) return items;
  }
}

export const supportApi = {
  allConversations,
  createConversation: (
    providerId: string,
    links: { serviceRequestId?: string; bookingId?: string } = {},
  ) =>
    apiClient.post<{ conversation: Conversation }>('/conversations', {
      body: { providerId, ...links },
    }),
  messages: (conversationId: string, page: number, signal?: AbortSignal) =>
    apiClient.getFresh<MessagesResponse>(
      `/conversations/${encodeURIComponent(conversationId)}/messages`,
      { query: { page, limit: 30 }, signal },
    ),
  sendMessage: (conversationId: string, body: string) =>
    apiClient.post<{ message: Message }>(
      `/conversations/${encodeURIComponent(conversationId)}/messages`,
      { body: { body } },
    ),
  allNotifications,
  markNotificationRead: (id: string) =>
    apiClient.patch<{ notification: Notification }>(
      `/notifications/${encodeURIComponent(id)}/read`,
    ),
};
