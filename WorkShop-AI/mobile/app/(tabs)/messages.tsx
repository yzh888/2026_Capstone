import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { router, Tabs, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, Pressable,
  Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { marketplaceApi } from '@/src/api/marketplace';
import { supportApi, type Conversation, type Message } from '@/src/api/support';
import { useAuth } from '@/src/context/AuthContext';
import { useSupport } from '@/src/context/SupportContext';
import { formatLocale } from '@/src/i18n';
import { supportStyles as styles } from '@/src/styles';
import { colors } from '@/src/theme';
import { formatDateTime } from '@/src/utils/format';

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
  const { t } = useTranslation();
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
    catch { setError('messages.mobile.loadConversationsFailed'); }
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
    ? item.customerDisplayName || t('messages.partner.customer')
    : providerNames.get(item.providerId) || t('messages.partner.provider');
  const conversationKind = (item: Conversation) => item.serviceRequestId
    ? t('messages.list.requestConversation')
    : item.bookingId ? t('messages.list.bookingConversation') : t('messages.list.generalEnquiry');

  return <SafeAreaView edges={['top']} style={styles.safe}>

    <View style={styles.header}>
      <View style={styles.headerCopy}>
        <Text style={styles.eyebrow}>
          {t(`messages.mobile.workspace.${workspace}`).toLocaleUpperCase(formatLocale())}
        </Text>
        <Text style={styles.title}>{t('messages.list.title')}</Text>
      </View>
    </View>
    {error ? <Text style={styles.error}>{t(error)}</Text> : null}
    <FlatList
      contentContainerStyle={[styles.listContent, { paddingBottom: tabBarHeight + 24 }]}
      data={conversations}
      keyExtractor={(item) => item.id}
      onRefresh={() => void refresh()}
      refreshing={loading}
      ListEmptyComponent={!loading ? <View style={styles.center}><MaterialIcons color={colors.primary} name="chat-bubble-outline" size={48} /><Text style={styles.stateTitle}>{t('messages.mobile.emptyTitle')}</Text><Text style={styles.stateCopy}>{workspace === 'provider' ? t('messages.mobile.providerEmpty') : t('messages.mobile.customerEmpty')}</Text></View> : null}
      renderItem={({ item }) => <Pressable
        onPress={() => router.push({ pathname: workspace === 'provider' ? '/(provider)/messages' : '/messages', params: { conversationId: item.id } } as never)}
        style={[styles.card, unreadIds.has(item.id.toLowerCase()) && styles.cardUnread]}>
        <View style={styles.avatar}><Text style={styles.avatarText}>{partner(item).slice(0, 2).toLocaleUpperCase(formatLocale())}</Text></View>
        <View style={styles.grow}><Text style={styles.cardTitle}>{partner(item)}</Text><Text style={styles.cardCopy}>{conversationKind(item)}</Text><Text style={styles.time}>{t('messages.list.updated', { time: formatDateTime(item.updatedAt) })}</Text></View>
        {unreadIds.has(item.id.toLowerCase()) ? <View style={styles.unreadDot} /> : <MaterialIcons color={colors.muted} name="chevron-right" size={22} />}
      </Pressable>}
    />
  </SafeAreaView>;
}

function ConversationView({ conversationId: initialId, providerId, serviceRequestId, bookingId }: {
  conversationId?: string; providerId?: string; serviceRequestId?: string; bookingId?: string;
}) {
  useBottomTabBarHeight();
  const { t } = useTranslation();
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
  const [providerName, setProviderName] = useState('');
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
        setError('messages.mobile.noLinkedConversation');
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
    })().catch(() => { if (active) { setError('messages.mobile.openFailed'); setLoading(false); } });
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
    } catch { setError('messages.mobile.loadFailed'); }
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
    } catch { setError('messages.mobile.loadEarlierFailed'); }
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
      setError('messages.mobile.deliveryUncertain');
    } finally { sendingLock.current = false; setSending(false); }
  };

  const partner = workspace === 'provider'
    ? conversation?.customerDisplayName || t('messages.partner.customer')
    : providerName || t('messages.partner.provider');
  return <SafeAreaView edges={['top', 'bottom']} style={styles.safe}>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.safe}>
      <View style={styles.header}>
        <Pressable accessibilityLabel={t('messages.mobile.backToConversations')} onPress={() => router.replace(workspace === 'provider' ? '/(provider)/messages' : '/messages')} style={[styles.backButton, { backgroundColor: 'transparent' }]}><MaterialIcons color={colors.primary} name="arrow-back" size={24} /></Pressable>
        <View style={styles.headerCopy}>
          <Text numberOfLines={1} style={[styles.title, { fontSize: 20 }]}>
            {partner}
          </Text>
        </View>
      </View>
      {error ? <Text style={styles.error}>{t(error)}</Text> : null}
      {loading && !messages.length ? <View style={styles.center}><ActivityIndicator color={colors.primary} /></View> : <FlatList
        ref={list}
        contentContainerStyle={styles.messageList}
        data={messages}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={hasEarlier ? <Pressable onPress={() => void earlier()} style={styles.earlierButton}><Text style={styles.earlierText}>{t('messages.conversation.loadEarlier')}</Text></Pressable> : null}
        onContentSizeChange={() => list.current?.scrollToEnd({ animated: false })}
        renderItem={({ item }) => {
          const own = item.senderId === user?.id;
          return <View style={own ? styles.bubbleRowOwn : styles.bubbleRowOther}><View style={[styles.bubble, own ? styles.bubbleOwn : styles.bubbleOther]}><Text style={own ? styles.bubbleTextOwn : styles.bubbleTextOther}>{item.body}</Text><Text style={own ? styles.bubbleTimeOwn : styles.bubbleTimeOther}>{formatDateTime(item.sentAt)}</Text></View></View>;
        }}
      />}
      <View style={styles.composer}>
        <TextInput maxLength={5000} multiline onChangeText={setDraft} placeholder={t('messages.mobile.placeholder')} placeholderTextColor={colors.muted} style={styles.input} value={draft} />
        <Pressable accessibilityLabel={t('messages.conversation.send')} disabled={!conversationId || !draft.trim() || sending} onPress={() => void send()} style={[styles.sendButton, (!conversationId || !draft.trim() || sending) && styles.sendDisabled]}>{sending ? <ActivityIndicator color={colors.white} /> : <MaterialIcons color={colors.white} name="send" size={21} />}</Pressable>
      </View>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}
