import { AppState } from 'react-native';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type PropsWithChildren } from 'react';
import { io, type Socket } from 'socket.io-client';

import { API_BASE_URL } from '@/src/api/client';
import { bookingsApi } from '@/src/api/bookings';
import { marketplaceApi } from '@/src/api/marketplace';
import { supportApi, type Conversation, type Notification } from '@/src/api/support';
import { useAuth } from '@/src/context/AuthContext';

const customerActivityTypes = new Set([
  'quote_received', 'quote_withdrawn', 'request_information_requested', 'request_declined',
  'booking_confirmed', 'booking_in_progress', 'booking_completed', 'booking_cancelled',
  'booking_reminder', 'reference_request_received', 'reference_request_accepted',
  'reference_request_declined', 'reference_response_received',
]);
const providerActivityTypes = new Set([
  'quote_accepted', 'quote_rejected', 'booking_created', 'booking_cancelled', 'booking_reminder',
]);

interface SupportContextValue {
  workspace: 'customer' | 'provider';
  currentProviderId: string | null;
  conversations: Conversation[];
  notifications: Notification[];
  unreadMessageCount: number;
  unreadActivityCount: number;
  socket: Socket | null;
  refreshConversations(): Promise<void>;
  refreshNotifications(): Promise<void>;
  markNotificationRead(id: string): Promise<void>;
}

const SupportContext = createContext<SupportContextValue | null>(null);
const socketUrl = API_BASE_URL.replace(/\/api\/v1\/?$/, '');

export function SupportProvider({ children }: PropsWithChildren) {
  const { isAuthenticated, token, user } = useAuth();
  const workspace = user?.roles.includes('provider') ? 'provider' : 'customer';
  const [currentProviderId, setCurrentProviderId] = useState<string | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [providerBookingIds, setProviderBookingIds] = useState(new Set<string>());

  const refreshConversations = useCallback(async () => {
    if (!isAuthenticated || !user) return;
    const [items, provider, bookings] = await Promise.all([
      supportApi.allConversations(),
      workspace === 'provider' ? marketplaceApi.currentProvider() : Promise.resolve(null),
      workspace === 'provider' ? bookingsApi.all() : Promise.resolve([]),
    ]);
    const providerId = provider?.provider.id ?? null;
    setCurrentProviderId(providerId);
    setProviderBookingIds(new Set(bookings.filter((item) => item.providerId === providerId).map((item) => item.id)));
    setConversations(items.filter((item) => workspace === 'provider'
      ? item.providerId === providerId && item.customerId !== user.id
      : item.customerId === user.id));
  }, [isAuthenticated, user, workspace]);

  const refreshNotifications = useCallback(async () => {
    if (!isAuthenticated) return;
    setNotifications(await supportApi.allNotifications());
  }, [isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) {
      setConversations([]);
      setNotifications([]);
      setCurrentProviderId(null);
      setProviderBookingIds(new Set());
      return;
    }
    void Promise.allSettled([refreshConversations(), refreshNotifications()]);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void Promise.allSettled([refreshConversations(), refreshNotifications()]);
    });
    return () => subscription.remove();
  }, [isAuthenticated, refreshConversations, refreshNotifications]);

  const socket = useMemo(() => {
    if (!isAuthenticated || !token) return null;
    return io(socketUrl, { autoConnect: false, reconnection: true, auth: { token } });
  }, [isAuthenticated, token]);

  useEffect(() => {
    if (!socket) return;
    const refresh = () => void Promise.allSettled([refreshConversations(), refreshNotifications()]);
    const recoverToken = (reason?: string | Error) => {
      const message = reason instanceof Error ? reason.message : reason;
      if (message === 'io server disconnect' || message === 'INVALID_ACCESS_TOKEN') {
        void refreshNotifications();
      }
    };
    socket.on('message:new', refresh);
    socket.on('conversation:created', refresh);
    socket.on('connect', refresh);
    socket.on('disconnect', recoverToken);
    socket.on('connect_error', recoverToken);
    socket.connect();
    return () => {
      socket.off('message:new', refresh);
      socket.off('conversation:created', refresh);
      socket.off('connect', refresh);
      socket.off('disconnect', recoverToken);
      socket.off('connect_error', recoverToken);
      socket.disconnect();
    };
  }, [socket, refreshConversations, refreshNotifications]);

  const conversationIds = useMemo(
    () => new Set(conversations.map((item) => item.id.toLowerCase())),
    [conversations],
  );
  const visibleNotifications = useMemo(() => notifications.filter((item) => {
    if (item.type === 'message_received') {
      const id = item.metadata?.conversationId;
      return typeof id === 'string' && conversationIds.has(id.toLowerCase());
    }
    return workspace === 'provider'
      ? providerActivityTypes.has(item.type)
        && (!item.type.startsWith('booking_')
          || (typeof item.metadata?.bookingId === 'string' && providerBookingIds.has(item.metadata.bookingId)))
      : customerActivityTypes.has(item.type);
  }), [conversationIds, notifications, providerBookingIds, workspace]);
  const unreadMessageCount = visibleNotifications.filter(
    (item) => !item.readAt && item.type === 'message_received',
  ).length;
  const unreadActivityCount = visibleNotifications.filter(
    (item) => !item.readAt && item.type !== 'message_received',
  ).length;

  const markNotificationRead = useCallback(async (id: string) => {
    const { notification } = await supportApi.markNotificationRead(id);
    setNotifications((current) => current.map((item) => item.id === id ? notification : item));
  }, []);

  const value = useMemo<SupportContextValue>(() => ({
    workspace,
    currentProviderId,
    conversations,
    notifications: visibleNotifications,
    unreadMessageCount,
    unreadActivityCount,
    socket,
    refreshConversations,
    refreshNotifications,
    markNotificationRead,
  }), [
    workspace, currentProviderId, conversations, visibleNotifications, unreadMessageCount,
    unreadActivityCount, socket, refreshConversations, refreshNotifications, markNotificationRead,
  ]);

  return <SupportContext.Provider value={value}>{children}</SupportContext.Provider>;
}

export function useSupport() {
  const context = useContext(SupportContext);
  if (!context) throw new Error('useSupport must be used within SupportProvider.');
  return context;
}
