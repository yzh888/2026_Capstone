import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Tabs } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { HapticTab } from '@/components/haptic-tab';
import { customerTabLayoutStyles as styles } from '@/src/styles';
import { colors, spacing } from '@/src/theme';
import { useSupport } from '@/src/context/SupportContext';

export default function CustomerTabLayout() {
  const { unreadActivityCount, unreadMessageCount } = useSupport();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(insets.bottom, spacing.xs);
  const tabBarHeight = 58 + bottomInset;
  const tabBarBottomOffset = Math.max(insets.bottom, spacing.sm);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: styles.scene,
        tabBarActiveBackgroundColor: colors.primarySoft,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
        tabBarButton: HapticTab,
        tabBarBadgeStyle: { backgroundColor: colors.accent, color: colors.white, fontSize: 9 },
        tabBarHideOnKeyboard: true,
        tabBarItemStyle: styles.item,
        tabBarLabelPosition: 'below-icon',
        tabBarLabelStyle: styles.label,
        tabBarStyle: [
          styles.bar,
          {
            bottom: tabBarBottomOffset,
            height: tabBarHeight,
            minHeight: tabBarHeight,
            paddingBottom: bottomInset,
          },
        ],
      }}>
      <Tabs.Screen
        name="index"
        options={{
          title: t('tabs.home'),
          tabBarAccessibilityLabel: t('tabs.customerHomeLabel'),
          tabBarIcon: ({ color, size }) => (
            <MaterialIcons color={color} name="home" size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="activity"
        options={{
          title: t('tabs.myActivity'),
          tabBarBadge: unreadActivityCount ? (unreadActivityCount > 99 ? t('tabs.badgeOverflow') : unreadActivityCount) : undefined,
          tabBarAccessibilityLabel: t('tabs.customerActivityLabel'),
          tabBarIcon: ({ color, size }) => (
            <MaterialIcons color={color} name="assignment" size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="search"
        options={{
          title: t('tabs.search'),
          tabBarAccessibilityLabel: t('tabs.searchLabel'),
          tabBarIcon: ({ color, size }) => (
            <MaterialIcons color={color} name="search" size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="messages"
        options={{
          title: t('tabs.messages'),
          tabBarBadge: unreadMessageCount ? (unreadMessageCount > 99 ? t('tabs.badgeOverflow') : unreadMessageCount) : undefined,
          tabBarAccessibilityLabel: t('tabs.customerMessagesLabel'),
          tabBarIcon: ({ color, size }) => (
            <MaterialIcons color={color} name="chat-bubble-outline" size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: t('tabs.profile'),
          tabBarAccessibilityLabel: t('tabs.customerProfileLabel'),
          tabBarIcon: ({ color, size }) => (
            <MaterialIcons color={color} name="person" size={size} />
          ),
        }}
      />
      <Tabs.Screen name="assistant" options={{
        href: null,
        // Match the chat's keyboard-driven bottom spacing without a second animation.
        tabBarVisibilityAnimationConfig: {
          show: { animation: 'timing', config: { duration: 0 } },
          hide: { animation: 'timing', config: { duration: 0 } },
        },
      }} />
      <Tabs.Screen name="notifications" options={{ href: null }} />
      <Tabs.Screen name="requests" options={{ href: null }} />
      <Tabs.Screen name="bookings" options={{ href: null }} />
      <Tabs.Screen
        name="search-results"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen name="compare-services" options={{ href: null }} />
      <Tabs.Screen
        name="provider-service"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="request-detail"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="booking-detail"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen name="payment-result" options={{ href: null }} />
    </Tabs>
  );
}
