import { roleSelectionStyles as styles } from '@/src/styles';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router, type Href } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AuthScreen } from '@/src/components/AuthScreen';
import { LanguageSelector } from '@/src/components/LanguageSelector';
import { formatLocale } from '@/src/i18n';
import { colors, spacing } from '@/src/theme';

function RoleCard({ icon, title, copy, role }: { icon: keyof typeof MaterialIcons.glyphMap; title: string; copy: string; role: 'customer' | 'provider' }) {
  const { t } = useTranslation();
  return <Pressable accessibilityRole="button" accessibilityLabel={t('mobileAuth.roleSelection.registerAs', { role: title })} onPress={() => router.push(`/(auth)/register?role=${role}` as Href)} style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}>
    <View style={styles.icon}><MaterialIcons name={icon} size={26} color={colors.primary} /></View><View style={styles.cardCopy}><Text style={styles.cardTitle}>{title}</Text><Text style={styles.copy}>{copy}</Text></View><MaterialIcons name="arrow-forward" size={22} color={colors.primary} />
  </Pressable>;
}
export default function RoleSelectionScreen() {
  const { t } = useTranslation();
  return <AuthScreen compact><Pressable accessibilityRole="button" accessibilityLabel={t('mobileAuth.roleSelection.back')} onPress={() => router.back()} style={styles.back}><MaterialIcons name="arrow-back" size={22} color={colors.text} /></Pressable>
    <View style={localStyles.language}><LanguageSelector /></View>
    <Text style={styles.eyebrow}>{t('mobileAuth.roleSelection.eyebrow').toLocaleUpperCase(formatLocale())}</Text><Text style={styles.title}>{t('mobileAuth.roleSelection.title')}</Text><Text style={styles.intro}>{t('mobileAuth.roleSelection.intro')}</Text>
    <View style={styles.cards}><RoleCard role="customer" icon="home-repair-service" title={t('register.customer')} copy={t('mobileAuth.roleSelection.customerCopy')} /><RoleCard role="provider" icon="handyman" title={t('mobileAuth.roleSelection.providerTitle')} copy={t('mobileAuth.roleSelection.providerCopy')} /></View>
    <Pressable accessibilityRole="link" onPress={() => router.replace('/(auth)/login' as Href)}><Text style={styles.login}>{t('mobileAuth.roleSelection.alreadyRegistered')} <Text style={styles.loginStrong}>{t('register.loginLink')}</Text></Text></Pressable>
  </AuthScreen>;
}

const localStyles = StyleSheet.create({
  language: { marginBottom: spacing.md },
});
