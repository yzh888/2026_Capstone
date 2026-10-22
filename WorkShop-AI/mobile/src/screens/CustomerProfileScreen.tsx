import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Link } from 'expo-router';
import { useState, type ComponentProps } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BrandMark } from '@/src/components/BrandMark';
import { PrimaryButton } from '@/src/components/Buttons';
import { useAuth } from '@/src/context/AuthContext';
import { customerProfileStyles as styles } from '@/src/styles';
import { colors, spacing } from '@/src/theme';

interface CustomerProfileScreenProps {
  bottomContentInset?: number;
}

function formatRole(role: string) {
  return role.charAt(0).toUpperCase() + role.slice(1);
}

function formatDate(value?: string) {
  if (!value) return 'Not available';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Not available';
  return new Intl.DateTimeFormat('en-AU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

function ProfileRow({
  icon,
  label,
  value,
}: {
  icon: ComponentProps<typeof MaterialIcons>['name'];
  label: string;
  value: string;
}) {
  return (
    <View style={styles.detailRow}>
      <View style={styles.detailIcon}>
        <MaterialIcons color={colors.primary} name={icon} size={20} />
      </View>
      <View style={styles.detailCopy}>
        <Text style={styles.detailLabel}>{label}</Text>
        <Text selectable style={styles.detailValue}>
          {value}
        </Text>
      </View>
    </View>
  );
}

export default function CustomerProfileScreen({
  bottomContentInset = 0,
}: CustomerProfileScreenProps) {
  const { user, logout } = useAuth();
  const [busy, setBusy] = useState(false);
  const [logoutError, setLogoutError] = useState('');

  const signOut = async () => {
    if (busy) return;
    setLogoutError('');
    setBusy(true);
    try {
      await logout();
    } catch {
      setLogoutError('Could not sign out. Please check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  const roles = user?.roles.map(formatRole).join(', ') || 'Customer';
  const accountStatus = user?.accountStatus || 'Not available';

  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: bottomContentInset + spacing.xl },
        ]}
        showsVerticalScrollIndicator={false}>
        <BrandMark />

        <View style={styles.header}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>
              {(user?.displayName || 'Customer').slice(0, 2).toUpperCase()}
            </Text>
          </View>
          <Text style={styles.name}>{user?.displayName || 'Customer'}</Text>
          <Text style={styles.email}>{user?.email || 'No email available'}</Text>
          <View style={styles.statusBadge}>
            <View style={styles.statusDot} />
            <Text style={styles.statusText}>{accountStatus}</Text>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Account information</Text>
          <View style={styles.detailsCard}>
            <ProfileRow
              icon="person-outline"
              label="Display name"
              value={user?.displayName || 'Not available'}
            />
            <ProfileRow
              icon="mail-outline"
              label="Email"
              value={user?.email || 'Not available'}
            />
            <ProfileRow
              icon="phone"
              label="Phone"
              value={user?.phone || 'Not provided'}
            />
            <ProfileRow icon="badge" label="Roles" value={roles} />
            <ProfileRow icon="verified-user" label="Account status" value={accountStatus} />
            <ProfileRow
              icon="calendar-today"
              label="Member since"
              value={formatDate(user?.createdAt)}
            />
          </View>
        </View>

        <View style={styles.logoutSection}>
          <Link href="/help" style={{ color: colors.primaryPressed, fontSize: 17, paddingVertical: 16 }}>Help Center & FAQ</Link>
          {logoutError ? <Text accessibilityLiveRegion="polite" style={{ color: colors.error }}>{logoutError}</Text> : null}
          <PrimaryButton
            label={busy ? 'Logging out…' : 'Log out'}
            loading={busy}
            onPress={signOut}
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
