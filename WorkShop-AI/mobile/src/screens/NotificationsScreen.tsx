import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useSupport } from '@/src/context/SupportContext';
import { formatLocale } from '@/src/i18n';
import { supportStyles as styles } from '@/src/styles';
import { colors } from '@/src/theme';
import type { Notification } from '@/src/api/support';
import { formatDateTime } from '@/src/utils/format';
import { notificationBody, notificationTitle } from '@/src/utils/notification';

type NotificationReturnTarget = 'customer-home' | 'customer-activity' | 'provider-jobs';

export function NotificationBell({ returnTo, returnTab }: { returnTo: NotificationReturnTarget; returnTab?: string }) {
  const { t } = useTranslation();
  const { unreadActivityCount: count, workspace } = useSupport();
  return <Pressable
    accessibilityLabel={count ? t('notifications.screen.bellUnread', { count }) : t('notifications.screen.bell')}
    accessibilityRole="button"
    onPress={() => router.push({
      pathname: workspace === 'provider' ? '/(provider)/notifications' : '/(tabs)/notifications',
      params: { returnTo, ...(returnTab ? { returnTab } : {}) },
    } as never)}
    style={styles.bell}>
    <MaterialIcons color={colors.primary} name="notifications-none" size={24} />
    {count ? <View style={styles.badge}><Text style={styles.badgeText}>{count > 99 ? '99+' : count}</Text></View> : null}
  </Pressable>;
}

function destination(item: Notification, workspace: 'customer' | 'provider', returnTo?: string, returnTab?: string) {
  const meta = item.metadata;
  const origin = {
    fromNotifications: '1',
    activityReturnTab: '',
    ...(returnTo ? { notificationsReturnTo: returnTo } : {}),
    ...(returnTab ? { notificationsReturnTab: returnTab } : {}),
  };
  if (item.type === 'message_received' && meta?.conversationId) {
    return workspace === 'provider'
      ? { pathname: '/(provider)/messages', params: { conversationId: meta.conversationId } }
      : { pathname: '/messages', params: { conversationId: meta.conversationId } };
  }
  if (workspace === 'provider') {
    if (meta?.requestId) return { pathname: '/(provider)/requests/[requestId]', params: { requestId: meta.requestId, ...origin } };
    if (meta?.bookingId) return { pathname: '/(provider)/bookings/[bookingId]', params: { bookingId: meta.bookingId, ...origin } };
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
  if (meta?.requestId) return { pathname: '/request-detail', params: { requestId: meta.requestId, ...origin } };
  if (meta?.bookingId) return { pathname: '/booking-detail', params: { bookingId: meta.bookingId, ...origin } };
  return null;
}

export default function NotificationsScreen() {
  const { t } = useTranslation();
  const routeParams = useLocalSearchParams<{ returnTo?: string | string[]; returnTab?: string | string[] }>();
  const returnTo = Array.isArray(routeParams.returnTo) ? routeParams.returnTo[0] : routeParams.returnTo;
  const returnTab = Array.isArray(routeParams.returnTab) ? routeParams.returnTab[0] : routeParams.returnTab;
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
      const target = destination(item, workspace, returnTo, returnTab);
      if (target) router.push(target as never);
    } finally {
      setOpeningId(null);
    }
  };
  const goBack = () => {
    if (returnTo === 'customer-home') {
      router.replace('/(tabs)');
      return;
    }
    if (returnTo === 'customer-activity') {
      router.replace({ pathname: '/(tabs)/activity', params: returnTab ? { tab: returnTab } : {} });
      return;
    }
    if (returnTo === 'provider-jobs') {
      router.replace({ pathname: '/(provider)/jobs', params: returnTab ? { tab: returnTab } : {} });
      return;
    }
    router.back();
  };

  return <SafeAreaView edges={['top']} style={styles.safe}>
    <View style={styles.header}>
      <Pressable accessibilityLabel={t('notifications.screen.back')} onPress={goBack} style={[styles.backButton, { backgroundColor: 'transparent' }]}>
        <MaterialIcons color={colors.primary} name="arrow-back" size={24} />
      </Pressable>
      <View style={styles.headerCopy}><Text style={styles.eyebrow}>{t(`messages.mobile.workspace.${workspace}`).toLocaleUpperCase(formatLocale())}</Text><Text style={styles.title}>{t('notifications.screen.title')}</Text></View>
    </View>
    <FlatList
      contentContainerStyle={styles.listContent}
      data={activityNotifications}
      keyExtractor={(item) => item.id}
      onRefresh={() => void refresh()}
      refreshing={loading}
      ListEmptyComponent={<View style={styles.center}><MaterialIcons color={colors.primary} name="notifications-none" size={46} /><Text style={styles.stateTitle}>{t('notifications.screen.emptyTitle')}</Text><Text style={styles.stateCopy}>{t('notifications.screen.emptyBody')}</Text></View>}
      renderItem={({ item }) => {
        const body = notificationBody(item);
        return <Pressable disabled={openingId === item.id} onPress={() => void open(item)} style={[styles.card, !item.readAt && styles.cardUnread]}>
          <View style={styles.avatar}><MaterialIcons color={colors.primary} name={item.type === 'message_received' ? 'chat-bubble-outline' : 'notifications-none'} size={23} /></View>
          <View style={styles.grow}><Text style={styles.cardTitle}>{notificationTitle(item)}</Text>{body ? <Text style={styles.cardCopy}>{body}</Text> : null}<Text style={styles.time}>{formatDateTime(item.createdAt)}</Text></View>
          {openingId === item.id ? <ActivityIndicator color={colors.primary} /> : !item.readAt ? <View style={styles.unreadDot} /> : <MaterialIcons color={colors.muted} name="chevron-right" size={22} />}
        </Pressable>;
      }}
    />
  </SafeAreaView>;
}
