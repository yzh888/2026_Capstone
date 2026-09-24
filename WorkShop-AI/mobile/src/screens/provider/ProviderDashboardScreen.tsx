import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router, type Href } from 'expo-router';
import type { ComponentProps } from 'react';
import { Pressable, Text, View } from 'react-native';

import { ProviderScreen } from '@/src/components/provider/ProviderScreen';
import { useAuth } from '@/src/context/AuthContext';
import { providerScreenStyles as styles } from '@/src/styles/provider/screens';
import { colors } from '@/src/theme';

type MaterialIconName = ComponentProps<typeof MaterialIcons>['name'];

interface QuickActionProps {
  icon: MaterialIconName;
  label: string;
  href?: Href;
}

function QuickAction({ icon, label, href }: QuickActionProps) {
  const disabled = !href;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => href && router.push(href)}
      style={({ pressed }) => [
        styles.actionCard,
        pressed && styles.actionCardPressed,
        disabled && styles.actionCardDisabled,
      ]}>
      <MaterialIcons color={colors.primary} name={icon} size={27} />
      <View>
        <Text style={styles.actionLabel}>{label}</Text>
        {disabled ? <Text style={styles.actionHint}>Coming soon</Text> : null}
      </View>
    </Pressable>
  );
}

function OverviewCard({ label }: { label: string }) {
  return (
    <View style={styles.overviewCard}>
      <Text style={styles.overviewValue}>—</Text>
      <Text style={styles.overviewLabel}>{label}</Text>
    </View>
  );
}

export default function ProviderDashboardScreen() {
  const { user } = useAuth();
  const firstName = user?.displayName?.trim().split(/\s+/)[0] || 'Provider';

  return (
    <ProviderScreen>
      <View style={styles.hero}>
        <View style={styles.heroAccent} />
        <Text style={styles.heroEyebrow}>PROVIDER WORKSPACE</Text>
        <Text style={styles.heroTitle}>Welcome, {firstName}</Text>
        <Text style={styles.heroCopy}>
          Manage your business presence and the work sent directly to you.
        </Text>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Profile setup</Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/(provider)/profile')}
          style={({ pressed }) => [styles.card, pressed && styles.actionCardPressed]}>
          <View style={styles.profileSetupRow}>
            <View style={styles.iconTile}>
              <MaterialIcons color={colors.primary} name="storefront" size={25} />
            </View>
            <View style={styles.grow}>
              <Text style={styles.cardTitle}>Complete your business profile</Text>
              <Text style={styles.cardCopy}>
                Profile details and setup tools will be available in a later step.
              </Text>
            </View>
            <MaterialIcons color={colors.primary} name="arrow-forward" size={22} />
          </View>
        </Pressable>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Quick actions</Text>
        <View style={styles.actionGrid}>
          <QuickAction icon="add-business" label="Add Service" />
          <QuickAction
            href="/(provider)/services"
            icon="design-services"
            label="Manage Services"
          />
          <QuickAction
            href={{ pathname: '/(provider)/jobs', params: { tab: 'bookings' } }}
            icon="event-note"
            label="View Bookings"
          />
          <QuickAction
            href={{ pathname: '/(provider)/jobs', params: { tab: 'requests' } }}
            icon="inbox"
            label="View Requests"
          />
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Overview</Text>
        <View style={styles.overviewGrid}>
          <OverviewCard label="Active Services" />
          <OverviewCard label="Pending Requests" />
          <OverviewCard label="Availability Status" />
        </View>
      </View>
    </ProviderScreen>
  );
}
