import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Tabs } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Platform, useWindowDimensions } from 'react-native';
import { ProviderTourBarBoundary, ProviderTourTabButton } from '@/src/components/onboarding/ProviderTourFrame';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { HapticTab } from '@/components/haptic-tab';
import { providerNavigationStyles as styles } from '@/src/styles/provider/navigation';
import { colors, spacing } from '@/src/theme';
import { useSupport } from '@/src/context/SupportContext';
import { ProviderTour } from '@/src/components/onboarding/ProviderTour';

export default function ProviderTabLayout() {
  const { unreadActivityCount, unreadMessageCount } = useSupport();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(insets.bottom, spacing.xs);
  const { fontScale } = useWindowDimensions();
  const labelSpace = Platform.OS === 'web' ? 0 : Math.max(0, fontScale - 1) * 24;
  const tabBarHeight = 58 + bottomInset + labelSpace;
  const tabBarBottomOffset = Math.max(insets.bottom, spacing.sm);

  return (
    <ProviderTour><Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: styles.scene,
        tabBarActiveBackgroundColor: colors.primarySoft,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
        tabBarButton: Platform.OS === 'web' ? HapticTab : ProviderTourTabButton,
        tabBarBackground: Platform.OS === 'web' ? undefined : () => <ProviderTourBarBoundary />,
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
          title: t('tabs.dashboard'),
          tabBarAccessibilityLabel: t('tabs.providerDashboardLabel'),
          tabBarIcon: ({ color, size }) => (
            <MaterialIcons color={color} name="dashboard" size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="messages"
        options={{
          title: t('tabs.messages'),
          tabBarBadge: unreadMessageCount ? (unreadMessageCount > 99 ? t('tabs.badgeOverflow') : unreadMessageCount) : undefined,
          tabBarAccessibilityLabel: t('tabs.providerMessagesLabel'),
          tabBarIcon: ({ color, size }) => (
            <MaterialIcons color={color} name="chat-bubble-outline" size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="jobs"
        options={{
          title: t('tabs.myJobs'),
          tabBarBadge: unreadActivityCount ? (unreadActivityCount > 99 ? t('tabs.badgeOverflow') : unreadActivityCount) : undefined,
          tabBarAccessibilityLabel: t('tabs.providerJobsLabel'),
          tabBarIcon: ({ color, size }) => (
            <MaterialIcons color={color} name="assignment" size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="services"
        options={{
          title: t('tabs.services'),
          tabBarAccessibilityLabel: t('tabs.providerServicesLabel'),
          tabBarIcon: ({ color, size }) => (
            <MaterialIcons color={color} name="handyman" size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="requests"
        options={{ href: null }}
      />
      <Tabs.Screen
        name="bookings"
        options={{ href: null }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: t('tabs.profile'),
          tabBarAccessibilityLabel: t('tabs.providerProfileLabel'),
          tabBarIcon: ({ color, size }) => (
            <MaterialIcons color={color} name="business" size={size} />
          ),
        }}
      />
      <Tabs.Screen name="availability" options={{ href: null }} />
      <Tabs.Screen name="demand-forecast" options={{ href: null }} />
      <Tabs.Screen name="notifications" options={{ href: null }} />
    </Tabs></ProviderTour>
  );
}
