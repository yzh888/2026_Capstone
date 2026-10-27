import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Link } from 'expo-router';
import { useState, type ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BrandMark } from '@/src/components/BrandMark';
import { PrimaryButton } from '@/src/components/Buttons';
import { LanguageSelector } from '@/src/components/LanguageSelector';
import { useAuth } from '@/src/context/AuthContext';
import i18n, { formatLocale } from '@/src/i18n';
import { customerProfileStyles as styles } from '@/src/styles';
import { colors, spacing } from '@/src/theme';
import { formatDate } from '@/src/utils/format';

interface CustomerProfileScreenProps {
  bottomContentInset?: number;
}

// Role and status values come from the API; only the label shown is translated.
function formatRole(role: string) {
  const fallback = role.charAt(0).toLocaleUpperCase(formatLocale()) + role.slice(1);
  return i18n.t(`profile.mobile.role.${role}`, { defaultValue: fallback });
}

function formatMemberSince(value?: string) {
  const formatted = value ? formatDate(value, { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  return formatted || i18n.t('profile.mobile.notAvailable');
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
        <Text style={styles.detailLabel}>{label.toLocaleUpperCase(formatLocale())}</Text>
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
  const { t } = useTranslation();
  const { user, logout } = useAuth();
  const [busy, setBusy] = useState(false);
  const [logoutFailed, setLogoutFailed] = useState(false);

  const signOut = async () => {
    if (busy) return;
    setLogoutFailed(false);
    setBusy(true);
    try {
      await logout();
    } catch {
      setLogoutFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const customerLabel = t('profile.mobile.role.customer');
  const roles = user?.roles.map(formatRole).join(', ') || customerLabel;
  const accountStatus = user?.accountStatus
    ? t(`profile.accountStatus.${user.accountStatus}`, { defaultValue: user.accountStatus })
    : t('profile.mobile.notAvailable');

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
              {(user?.displayName || customerLabel).slice(0, 2).toLocaleUpperCase(formatLocale())}
            </Text>
          </View>
          <Text style={styles.name}>{user?.displayName || customerLabel}</Text>
          <Text style={styles.email}>{user?.email || t('profile.mobile.noEmail')}</Text>
          <View style={styles.statusBadge}>
            <View style={styles.statusDot} />
            <Text style={styles.statusText}>{accountStatus}</Text>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t('profile.mobile.accountInformation')}</Text>
          <View style={styles.detailsCard}>
            <ProfileRow
              icon="person-outline"
              label={t('profile.customer.displayName')}
              value={user?.displayName || t('profile.mobile.notAvailable')}
            />
            <ProfileRow
              icon="mail-outline"
              label={t('profile.customer.email')}
              value={user?.email || t('profile.mobile.notAvailable')}
            />
            <ProfileRow
              icon="phone"
              label={t('profile.customer.phone')}
              value={user?.phone || t('profile.mobile.notProvided')}
            />
            <ProfileRow icon="badge" label={t('profile.mobile.roles')} value={roles} />
            <ProfileRow icon="verified-user" label={t('profile.customer.accountStatus')} value={accountStatus} />
            <ProfileRow
              icon="calendar-today"
              label={t('profile.mobile.memberSince')}
              value={formatMemberSince(user?.createdAt)}
            />
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t('profile.mobile.preferences')}</Text>
          <View style={[styles.detailsCard, localStyles.languageCard]}>
            <LanguageSelector />
          </View>
        </View>

        <View style={styles.logoutSection}>
          <Link href="/help" style={{ color: colors.primaryPressed, fontSize: 17, paddingVertical: 16 }}>{t('profile.mobile.helpLink')}</Link>
          {logoutFailed ? <Text accessibilityLiveRegion="polite" style={{ color: colors.error }}>{t('profile.mobile.logoutError')}</Text> : null}
          <PrimaryButton
            label={busy ? t('profile.mobile.loggingOut') : t('profile.mobile.logOut')}
            loading={busy}
            onPress={signOut}
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const localStyles = StyleSheet.create({
  languageCard: { padding: spacing.md },
});
