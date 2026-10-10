import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useSupport } from '@/src/context/SupportContext';
import { supportStyles as styles } from '@/src/styles';
import { colors } from '@/src/theme';
import type { Notification } from '@/src/api/support';

export function NotificationBell() {
  const { unreadActivityCount: count, workspace } = useSupport();
  return <Pressable
    accessibilityLabel={`Notifications${count ? `, ${count} unread` : ''}`}
    accessibilityRole="button"
    onPress={() => router.push((workspace === 'provider' ? '/(provider)/notifications' : '/notifications') as never)}
    style={styles.bell}>
    <MaterialIcons color={colors.primary} name="notifications-none" size={24} />
    {count ? <View style={styles.badge}><Text style={styles.badgeText}>{count > 99 ? '99+' : count}</Text></View> : null}
  </Pressable>;
}

function destination(item: Notification, workspace: 'customer' | 'provider') {
  const meta = item.metadata;
  if (item.type === 'message_received' && meta?.conversationId) {
    return workspace === 'provider'
      ? { pathname: '/(provider)/messages', params: { conversationId: meta.conversationId } }
      : { pathname: '/messages', params: { conversationId: meta.conversationId } };
  }
  if (workspace === 'provider') {
    if (meta?.requestId) return { pathname: '/(provider)/requests/[requestId]', params: { requestId: meta.requestId } };
    if (meta?.bookingId) return { pathname: '/(provider)/bookings/[bookingId]', params: { bookingId: meta.bookingId } };
    return null;
  }
  if (meta?.referenceRequestId) {
    return {
      pathname: '/activity', params: {
        tab: 'references',
        scope: item.type === 'reference_request_received' ? 'received' : 'sent',
        referenceId: meta.referenceRequestId,
      }
    };
  }
  if (meta?.requestId) return { pathname: '/request-detail', params: { requestId: meta.requestId } };
  if (meta?.bookingId) return { pathname: '/booking-detail', params: { bookingId: meta.bookingId } };
  return null;
}

export default function NotificationsScreen() {
  const { markNotificationRead, notifications, refreshNotifications, workspace } = useSupport();
  const [loading, setLoading] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);

  const activityNotifications = notifications.filter(
    (item) => item.type !== 'message_received',
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    try { await refreshNotifications(); } finally { setLoading(false); }
  }, [refreshNotifications]);
  useFocusEffect(useCallback(() => { void refreshNotifications(); }, [refreshNotifications]));

  const open = async (item: Notification) => {
    if (openingId) return;
    setOpeningId(item.id);
    try {
      if (!item.readAt) await markNotificationRead(item.id);
      const target = destination(item, workspace);
      if (target) router.push(target as never);
    } finally {
      setOpeningId(null);
    }
  };

  return <SafeAreaView edges={['top']} style={styles.safe}>
    <View style={styles.header}>
      <Pressable accessibilityLabel="Go back" onPress={() => router.back()} style={[styles.backButton, { backgroundColor: 'transparent' }]}>
        <MaterialIcons color={colors.primary} name="arrow-back" size={24} />
      </Pressable>
      <View style={styles.headerCopy}><Text style={styles.eyebrow}>{workspace.toUpperCase()} WORKSPACE</Text><Text style={styles.title}>Notifications</Text></View>
    </View>
    <FlatList
      contentContainerStyle={styles.listContent}
      data={activityNotifications}
      keyExtractor={(item) => item.id}
      onRefresh={() => void refresh()}
      refreshing={loading}
      ListEmptyComponent={<View style={styles.center}><MaterialIcons color={colors.primary} name="notifications-none" size={46} /><Text style={styles.stateTitle}>No notifications yet</Text><Text style={styles.stateCopy}>Updates about activities will appear here.</Text></View>}
      renderItem={({ item }) => <Pressable disabled={openingId === item.id} onPress={() => void open(item)} style={[styles.card, !item.readAt && styles.cardUnread]}>
        <View style={styles.avatar}><MaterialIcons color={colors.primary} name={item.type === 'message_received' ? 'chat-bubble-outline' : 'notifications-none'} size={23} /></View>
        <View style={styles.grow}><Text style={styles.cardTitle}>{item.title}</Text>{item.body ? <Text style={styles.cardCopy}>{item.body}</Text> : null}<Text style={styles.time}>{new Date(item.createdAt).toLocaleString()}</Text></View>
        {openingId === item.id ? <ActivityIndicator color={colors.primary} /> : !item.readAt ? <View style={styles.unreadDot} /> : <MaterialIcons color={colors.muted} name="chevron-right" size={22} />}
      </Pressable>}
    />
  </SafeAreaView>;
}
