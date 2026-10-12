import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { router, Tabs, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, Pressable,
  Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { marketplaceApi } from '@/src/api/marketplace';
import { supportApi, type Conversation, type Message } from '@/src/api/support';
import { useAuth } from '@/src/context/AuthContext';
import { useSupport } from '@/src/context/SupportContext';
import { supportStyles as styles } from '@/src/styles';
import { colors } from '@/src/theme';

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function mergeMessages(current: Message[], incoming: Message[]) {
  return [...new Map([...current, ...incoming].map((item) => [item.id, item])).values()]
    .sort((a, b) => a.sentAt.localeCompare(b.sentAt) || a.id.localeCompare(b.id));
}

export default function MessagesScreen() {
  const params = useLocalSearchParams<{
    conversationId?: string | string[];
    providerId?: string | string[];
    serviceRequestId?: string | string[];
    bookingId?: string | string[];
  }>();
  const conversationId = first(params.conversationId);
  const providerId = first(params.providerId);
  const serviceRequestId = first(params.serviceRequestId);
  const bookingId = first(params.bookingId);
  const isConversationDetail = Boolean(conversationId || providerId);

  return (
    <>
      <Tabs.Screen
        options={{
          tabBarStyle: isConversationDetail
            ? { display: 'none' }
            : undefined,
        }}
      />

      {isConversationDetail ? (
        <ConversationView
          conversationId={conversationId}
          providerId={providerId}
          serviceRequestId={serviceRequestId}
          bookingId={bookingId}
        />
      ) : (
        <ConversationList />
      )}
    </>
  );
}

function ConversationList() {
  const tabBarHeight = useBottomTabBarHeight();
  const { conversations, notifications, refreshConversations, refreshNotifications, workspace } = useSupport();
  const [providerNames, setProviderNames] = useState(new Map<string, string>());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const unreadIds = useMemo(() => new Set(notifications.flatMap((item) =>
    !item.readAt && item.type === 'message_received' && item.metadata?.conversationId
      ? [item.metadata.conversationId.toLowerCase()] : [])), [notifications]);

  const refresh = useCallback(async () => {
    setLoading(true); setError('');
    try { await Promise.all([refreshConversations(), refreshNotifications()]); }
    catch { setError('Unable to load conversations. Check your connection and try again.'); }
    finally { setLoading(false); }
  }, [refreshConversations, refreshNotifications]);
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));

  useEffect(() => {
    if (workspace !== 'customer') return;
    const ids = [...new Set(conversations.map((item) => item.providerId))];
    void Promise.allSettled(ids.map((id) => marketplaceApi.provider(id))).then((results) => {
      setProviderNames(new Map(ids.flatMap((id, index) => results[index].status === 'fulfilled'
        ? [[id, results[index].value.provider.businessName] as const] : [])));
    });
  }, [conversations, workspace]);

  const partner = (item: Conversation) => workspace === 'provider'
    ? item.customerDisplayName || 'Customer'
    : providerNames.get(item.providerId) || 'Service provider';

  return <SafeAreaView edges={['top']} style={styles.safe}>

    <View style={styles.header}>
      <View style={styles.headerCopy}>
        <Text style={styles.eyebrow}>
          {workspace.toUpperCase()} WORKSPACE
        </Text>
        <Text style={styles.title}>Messages</Text>
      </View>
    </View>
    {error ? <Text style={styles.error}>{error}</Text> : null}
    <FlatList
      contentContainerStyle={[styles.listContent, { paddingBottom: tabBarHeight + 24 }]}
      data={conversations}
      keyExtractor={(item) => item.id}
      onRefresh={() => void refresh()}
      refreshing={loading}
      ListEmptyComponent={!loading ? <View style={styles.center}><MaterialIcons color={colors.primary} name="chat-bubble-outline" size={48} /><Text style={styles.stateTitle}>No messages yet</Text><Text style={styles.stateCopy}>{workspace === 'provider' ? 'Customer conversations will appear here.' : 'Open a provider and tap Message to start a conversation.'}</Text></View> : null}
      renderItem={({ item }) => <Pressable
        onPress={() => router.push({ pathname: workspace === 'provider' ? '/(provider)/messages' : '/messages', params: { conversationId: item.id } } as never)}
        style={[styles.card, unreadIds.has(item.id.toLowerCase()) && styles.cardUnread]}>
        <View style={styles.avatar}><Text style={styles.avatarText}>{partner(item).slice(0, 2).toUpperCase()}</Text></View>
        <View style={styles.grow}><Text style={styles.cardTitle}>{partner(item)}</Text><Text style={styles.cardCopy}>{item.serviceRequestId ? 'Request conversation' : item.bookingId ? 'Booking conversation' : 'General enquiry'}</Text><Text style={styles.time}>Updated {new Date(item.updatedAt).toLocaleString()}</Text></View>
        {unreadIds.has(item.id.toLowerCase()) ? <View style={styles.unreadDot} /> : <MaterialIcons color={colors.muted} name="chevron-right" size={22} />}
      </Pressable>}
    />
  </SafeAreaView>;
}

function ConversationView({ conversationId: initialId, providerId, serviceRequestId, bookingId }: {
  conversationId?: string; providerId?: string; serviceRequestId?: string; bookingId?: string;
}) {
  useBottomTabBarHeight();
  const { user } = useAuth();
  const {
    conversations, markNotificationRead, notifications, refreshConversations,
    socket, workspace,
  } = useSupport();
  const [conversationId, setConversationId] = useState(initialId);
  const [messages, setMessages] = useState<Message[]>([]);
  const [page, setPage] = useState(1);
  const [hasEarlier, setHasEarlier] = useState(false);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [providerName, setProviderName] = useState('Service provider');
  const list = useRef<FlatList<Message>>(null);
  const sendingLock = useRef(false);
  const conversation = conversations.find((item) => item.id === conversationId);

  useEffect(() => {
    const id = conversation?.providerId ?? providerId;
    if (workspace !== 'customer' || !id) return;
    let active = true;
    void marketplaceApi.provider(id).then(({ provider }) => {
      if (active) setProviderName(provider.businessName);
    }).catch(() => { });
    return () => { active = false; };
  }, [conversation?.providerId, providerId, workspace]);

  useEffect(() => {
    if (conversationId) return;
    let active = true;
    void (async () => {
      const existing = conversations.find((item) => (!providerId || item.providerId === providerId)
        && item.serviceRequestId === (serviceRequestId ?? null)
        && item.bookingId === (bookingId ?? null));
      if (existing) {
        setConversationId(existing.id);
        return;
      }
      if (workspace === 'provider') {
        setError('No conversation is linked to this request or booking yet.');
        setLoading(false);
        return;
      }
      if (!providerId) return;
      const opened = (await supportApi.createConversation(providerId, {
        ...(serviceRequestId ? { serviceRequestId } : {}),
        ...(bookingId ? { bookingId } : {}),
      })).conversation;
      if (!active) return;
      setConversationId(opened.id);
      await refreshConversations();
    })().catch(() => { if (active) { setError('Unable to open this conversation.'); setLoading(false); } });
    return () => { active = false; };
  }, [bookingId, conversationId, conversations, providerId, refreshConversations, serviceRequestId, workspace]);

  const loadLatest = useCallback(async () => {
    if (!conversationId) return;
    setLoading(true); setError('');
    try {
      const firstPage = await supportApi.messages(conversationId, 1);
      const latestPage = Math.max(1, firstPage.pagination.totalPages);
      const latest = latestPage === 1 ? firstPage : await supportApi.messages(conversationId, latestPage);
      setMessages((current) => mergeMessages(current, latest.messages));
      setPage(latestPage); setHasEarlier(latestPage > 1);
      const unread = notifications.filter((item) => !item.readAt
        && item.type === 'message_received'
        && item.metadata?.conversationId?.toLowerCase() === conversationId.toLowerCase());
      await Promise.allSettled(unread.map((item) => markNotificationRead(item.id)));
    } catch { setError('Unable to load messages.'); }
    finally { setLoading(false); }
  }, [conversationId, markNotificationRead, notifications]);
  useFocusEffect(useCallback(() => { void loadLatest(); }, [loadLatest]));

  useEffect(() => {
    if (!socket || !conversationId) return;
    const subscribe = () => socket.emit('conversation:subscribe', { conversationId });
    const incoming = (event: { conversationId: string; message: Message }) => {
      if (event.conversationId.toLowerCase() === conversationId.toLowerCase()) {
        setMessages((current) => mergeMessages(current, [event.message]));
      }
    };
    const recover = () => { subscribe(); void loadLatest(); };
    socket.on('message:new', incoming); socket.on('connect', recover);
    if (socket.connected) subscribe();
    return () => {
      socket.off('message:new', incoming); socket.off('connect', recover);
      socket.emit('conversation:unsubscribe', { conversationId });
    };
  }, [conversationId, loadLatest, socket]);

  const earlier = async () => {
    if (!conversationId || page <= 1) return;
    try {
      const result = await supportApi.messages(conversationId, page - 1);
      setMessages((current) => mergeMessages(result.messages, current));
      setPage(page - 1); setHasEarlier(page - 1 > 1);
    } catch { setError('Unable to load earlier messages.'); }
  };

  const send = async () => {
    const body = draft.trim();
    if (!conversationId || !body || sendingLock.current) return;
    sendingLock.current = true; setSending(true); setError('');
    try {
      const result = await supportApi.sendMessage(conversationId, body);
      setMessages((current) => mergeMessages(current, [result.message]));
      setDraft(''); void refreshConversations();
    } catch {
      setError('Delivery could not be confirmed. Your message is still in the box; check the conversation before sending again.');
    } finally { sendingLock.current = false; setSending(false); }
  };

  const partner = workspace === 'provider'
    ? conversation?.customerDisplayName || 'Customer'
    : providerName;
  return <SafeAreaView edges={['top', 'bottom']} style={styles.safe}>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.safe}>
      <View style={styles.header}>
        <Pressable accessibilityLabel="Back to conversations" onPress={() => router.replace(workspace === 'provider' ? '/(provider)/messages' : '/messages')} style={[styles.backButton, { backgroundColor: 'transparent' }]}><MaterialIcons color={colors.primary} name="arrow-back" size={24} /></Pressable>
        <View style={styles.headerCopy}>
          <Text numberOfLines={1} style={[styles.title, { fontSize: 20 }]}>
            {partner}
          </Text>
        </View>
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {loading && !messages.length ? <View style={styles.center}><ActivityIndicator color={colors.primary} /></View> : <FlatList
        ref={list}
        contentContainerStyle={styles.messageList}
        data={messages}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={hasEarlier ? <Pressable onPress={() => void earlier()} style={styles.earlierButton}><Text style={styles.earlierText}>Load earlier messages</Text></Pressable> : null}
        onContentSizeChange={() => list.current?.scrollToEnd({ animated: false })}
        renderItem={({ item }) => {
          const own = item.senderId === user?.id;
          return <View style={own ? styles.bubbleRowOwn : styles.bubbleRowOther}><View style={[styles.bubble, own ? styles.bubbleOwn : styles.bubbleOther]}><Text style={own ? styles.bubbleTextOwn : styles.bubbleTextOther}>{item.body}</Text><Text style={own ? styles.bubbleTimeOwn : styles.bubbleTimeOther}>{new Date(item.sentAt).toLocaleString()}</Text></View></View>;
        }}
      />}
      <View style={styles.composer}>
        <TextInput maxLength={5000} multiline onChangeText={setDraft} placeholder="Write a message…" placeholderTextColor={colors.muted} style={styles.input} value={draft} />
        <Pressable accessibilityLabel="Send message" disabled={!conversationId || !draft.trim() || sending} onPress={() => void send()} style={[styles.sendButton, (!conversationId || !draft.trim() || sending) && styles.sendDisabled]}>{sending ? <ActivityIndicator color={colors.white} /> : <MaterialIcons color={colors.white} name="send" size={21} />}</Pressable>
      </View>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}
