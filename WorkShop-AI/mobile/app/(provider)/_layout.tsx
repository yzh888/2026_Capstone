import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { HapticTab } from '@/components/haptic-tab';
import { providerNavigationStyles as styles } from '@/src/styles/provider/navigation';
import { colors, spacing } from '@/src/theme';

export default function ProviderTabLayout() {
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
          title: 'Dashboard',
          tabBarAccessibilityLabel: 'Provider dashboard',
          tabBarIcon: ({ color, size }) => (
            <MaterialIcons color={color} name="dashboard" size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="messages"
        options={{
          title: 'Messages',
          tabBarAccessibilityLabel: 'Provider messages',
          tabBarIcon: ({ color, size }) => (
            <MaterialIcons color={color} name="chat-bubble-outline" size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="jobs"
        options={{
          title: 'My Jobs',
          tabBarAccessibilityLabel: 'Provider requests and bookings',
          tabBarIcon: ({ color, size }) => (
            <MaterialIcons color={color} name="assignment" size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="services"
        options={{
          title: 'Services',
          tabBarAccessibilityLabel: 'Provider services',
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
          title: 'Profile',
          tabBarAccessibilityLabel: 'Provider profile',
          tabBarIcon: ({ color, size }) => (
            <MaterialIcons color={color} name="business" size={size} />
          ),
        }}
      />
      <Tabs.Screen name="availability" options={{ href: null }} />
    </Tabs>
  );
}
