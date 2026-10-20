import { apiRequest, cachedApiRead, ApiError } from './client';
import { bookingsApi } from './bookings';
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
async function notificationPage(page: number, unread: boolean | undefined, signal?: AbortSignal, force = false) {
  const unreadQuery = unread === undefined ? '' : `unread=${unread}&`;
  return cachedApiRead<{ notifications: Notification[]; pagination: Pagination }>(`/notifications?${unreadQuery}page=${page}&limit=100`, signal, force);
}
async function notifications(unread: boolean | undefined, signal?: AbortSignal, force = false) {
  const items: Notification[] = [];
  for (let page = 1; ; page++) {
    const result = await notificationPage(page, unread, signal, force);
    items.push(...result.notifications);
    if (signal?.aborted || page >= result.pagination.totalPages) return items;
  }
}

const customerRequestNotificationTypes = new Set([
  'quote_received',
  'quote_withdrawn',
  'request_information_requested',
  'request_declined',
]);
const customerBookingNotificationTypes = new Set([
  'booking_confirmed',
  'booking_in_progress',
  'booking_completed',
  'booking_cancelled',
  'booking_reminder',
]);
const receivedReferenceNotificationTypes = new Set([
  'reference_request_received',
]);
const sentReferenceNotificationTypes = new Set([
  'reference_request_accepted',
  'reference_request_declined',
  'reference_response_received',
]);
const providerRequestNotificationTypes = new Set([
  'service_request_received',
  'quote_accepted',
  'quote_rejected',
]);
const providerBookingNotificationTypes = new Set([
  'booking_created',
  'booking_cancelled',
  'booking_reminder',
]);

export function customerActivityNotificationPath(notification: Notification) {
  const referenceRequestId = notification.metadata?.referenceRequestId;
  if (typeof referenceRequestId === 'string') {
    if (receivedReferenceNotificationTypes.has(notification.type)) {
      return `/customer/references?scope=received&id=${encodeURIComponent(referenceRequestId)}`;
    }
    if (sentReferenceNotificationTypes.has(notification.type)) {
      return `/customer/references?scope=sent&id=${encodeURIComponent(referenceRequestId)}`;
    }
  }
  const requestId = notification.metadata?.requestId;
  if (customerRequestNotificationTypes.has(notification.type) && typeof requestId === 'string') {
    return `/customer/requests/${encodeURIComponent(requestId)}`;
  }
  const bookingId = notification.metadata?.bookingId;
  if (customerBookingNotificationTypes.has(notification.type) && typeof bookingId === 'string') {
    return `/customer/bookings/${encodeURIComponent(bookingId)}`;
  }
  return null;
}

export function providerActivityNotificationPath(notification: Notification) {
  const requestId = notification.metadata?.requestId;
  if (providerRequestNotificationTypes.has(notification.type) && typeof requestId === 'string') {
    return `/provider/requests/${encodeURIComponent(requestId)}`;
  }
  const bookingId = notification.metadata?.bookingId;
  if (providerBookingNotificationTypes.has(notification.type) && typeof bookingId === 'string') {
    return `/provider/bookings/${encodeURIComponent(bookingId)}`;
  }
  return null;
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
    return (await notifications(true, signal, force)).filter((notification) =>
      notification.type === 'message_received'
      && typeof notification.metadata?.conversationId === 'string');
  },
  async providerUnreadMessageNotifications(userId: string, signal?: AbortSignal, force = false) {
    const [unread, conversations, { provider }] = await Promise.all([
      supportApi.unreadMessageNotifications(signal, force),
      listAll(signal, force),
      bookingsApi.ownProvider(signal),
    ]);
    const conversationIds = new Set(conversations
      .filter((conversation) => conversation.providerId === provider.id && conversation.customerId !== userId)
      .map((conversation) => conversation.id.toLowerCase()));
    return unread.filter((notification) => {
      const conversationId = notification.metadata?.conversationId;
      return typeof conversationId === 'string' && conversationIds.has(conversationId.toLowerCase());
    });
  },
  async customerActivityNotifications(userId: string, options: { unreadOnly?: boolean; signal?: AbortSignal; force?: boolean } = {}) {
    const { unreadOnly = false, signal, force = false } = options;
    const candidates = (await notifications(unreadOnly ? true : undefined, signal, force))
      .filter((notification) => customerActivityNotificationPath(notification));
    const hasBookingNotifications = candidates.some((notification) => customerBookingNotificationTypes.has(notification.type));
    if (!hasBookingNotifications) return candidates;
    const customerBookingIds = new Set((await bookingsApi.all(signal, force))
      .filter((booking) => booking.customerId === userId)
      .map((booking) => booking.id));
    return candidates.filter((notification) => {
      if (!customerBookingNotificationTypes.has(notification.type)) return true;
      const bookingId = notification.metadata?.bookingId;
      return typeof bookingId === 'string' && customerBookingIds.has(bookingId);
    });
  },
  async providerActivityNotifications(userId: string, options: { unreadOnly?: boolean; signal?: AbortSignal; force?: boolean } = {}) {
    const { unreadOnly = false, signal, force = false } = options;
    const candidates = (await notifications(unreadOnly ? true : undefined, signal, force))
      .filter((notification) => providerActivityNotificationPath(notification));
    if (!candidates.length) return { requests: [], bookings: [] };

    const { provider } = await bookingsApi.ownProvider(signal);
    const requestCandidates = candidates.filter((notification) => providerRequestNotificationTypes.has(notification.type));
    const quoteIds = [...new Set(requestCandidates.flatMap((notification) =>
      typeof notification.metadata?.quoteId === 'string' ? [notification.metadata.quoteId] : []))];
    const requestIds = [...new Set(requestCandidates.flatMap((notification) =>
      typeof notification.metadata?.requestId === 'string' ? [notification.metadata.requestId] : []))];
    const [quoteResults, requestResults, allBookings] = await Promise.all([
      Promise.allSettled(quoteIds.map((id) => bookingsApi.quote(id, signal, force))),
      Promise.allSettled(requestIds.map((id) => bookingsApi.request(id, signal, force))),
      candidates.some((notification) => providerBookingNotificationTypes.has(notification.type))
        ? bookingsApi.all(signal, force)
        : Promise.resolve([]),
    ]);
    const providerQuotes = new Map(quoteIds.flatMap((id, index) => {
      const result = quoteResults[index];
      return result.status === 'fulfilled' && result.value.quote.providerId === provider.id
        ? [[id, result.value.quote] as const]
        : [];
    }));
    const accessibleRequestIds = new Set(requestIds.filter((_, index) => requestResults[index].status === 'fulfilled'));
    const providerBookingIds = new Set(allBookings
      .filter((booking) => booking.providerId === provider.id && booking.customerId !== userId)
      .map((booking) => booking.id));

    return {
      requests: requestCandidates.filter((notification) => {
        const requestId = notification.metadata?.requestId;

        if (
          typeof requestId !== 'string'
          || !accessibleRequestIds.has(requestId)
        ) {
          return false;
        }

        if (notification.type === 'service_request_received') {
          return true;
        }

        const quoteId = notification.metadata?.quoteId;
        const quote =
          typeof quoteId === 'string'
            ? providerQuotes.get(quoteId)
            : undefined;

        return Boolean(
          quote
          && quote.serviceRequestId === requestId
        );
      }),

      bookings: candidates.filter((notification) => {
        if (!providerBookingNotificationTypes.has(notification.type)) return false;
        const bookingId = notification.metadata?.bookingId;
        return typeof bookingId === 'string' && providerBookingIds.has(bookingId);
      }),
    };
  },
  markNotificationRead(id: string) {
    return apiRequest<{ notification: Notification }>(`/notifications/${id}/read`, { method: 'PATCH' });
  },
};
