import { registerStyles as styles } from '@/src/styles';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AuthInput } from '@/src/components/AuthInput';
import { AuthScreen } from '@/src/components/AuthScreen';
import { PrimaryButton } from '@/src/components/Buttons';
import { LanguageSelector } from '@/src/components/LanguageSelector';
import { useAuth } from '@/src/context/AuthContext';
import { formatLocale } from '@/src/i18n';
import { colors, spacing } from '@/src/theme';
import type { RegistrationRole } from '@/src/types/auth';
import { userMessageText, type UserMessage } from '@/src/utils/errors';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export default function RegisterScreen() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ role?: string }>();
  const role: RegistrationRole = params.role === 'provider' ? 'provider' : 'customer';
  const { register } = useAuth();
  // The error is kept as a key or error object so a visible message follows a language change.
  const [name, setName] = useState(''); const [businessName, setBusinessName] = useState(''); const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [confirm, setConfirm] = useState(''); const [error, setError] = useState<UserMessage | null>(null); const [busy, setBusy] = useState(false);
  const submit = async () => {
    setError(null);
    if (name.trim().length < 2) return setError({ key: 'errors.NAME_TOO_SHORT' });
    if (role === 'provider' && businessName.trim().length < 2) return setError({ key: 'errors.BUSINESS_NAME_TOO_SHORT' });
    if (!emailPattern.test(email.trim())) return setError({ key: 'errors.field.email' });
    if (password.length < 12) return setError({ key: 'errors.PASSWORD_TOO_SHORT' });
    if (password.length > 128) return setError({ key: 'mobileAuth.validation.passwordTooLong' });
    if (password !== confirm) return setError({ key: 'mobileAuth.validation.passwordsMismatch' });
    setBusy(true);
    try { await register({ name: name.trim(), email: email.trim(), password }, role, businessName); }
    catch (caught) { setError({ error: caught }); }
    finally { setBusy(false); }
  };
  const eyebrow = role === 'provider' ? t('mobileAuth.register.eyebrowProvider') : t('register.customer');
  return <AuthScreen compact>
    <Pressable accessibilityRole="button" accessibilityLabel={t('mobileAuth.register.back')} onPress={() => router.back()} style={styles.back}><MaterialIcons name="arrow-back" size={22} color={colors.text} /></Pressable>
    <View style={localStyles.language}><LanguageSelector /></View>
    <Text style={styles.eyebrow}>{eyebrow.toLocaleUpperCase(formatLocale())}</Text><Text style={styles.title}>{t('register.title')}</Text><Text style={styles.copy}>{role === 'provider' ? t('mobileAuth.register.providerCopy') : t('mobileAuth.register.customerCopy')}</Text>
    <View style={styles.form}>
      <AuthInput label={t('register.name')} placeholder={t('mobileAuth.register.namePlaceholder')} value={name} onChangeText={setName} autoCapitalize="words" autoComplete="name" maxLength={120} />
      {role === 'provider' ? <AuthInput label={t('providerRegistration.businessName')} placeholder={t('mobileAuth.register.businessNamePlaceholder')} value={businessName} onChangeText={setBusinessName} autoCapitalize="words" maxLength={160} /> : null}
      <AuthInput label={t('register.email')} placeholder={t('register.emailPlaceholder')} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" maxLength={320} />
      <AuthInput label={t('register.password')} placeholder={t('register.passwordHint')} value={password} onChangeText={setPassword} password autoComplete="new-password" maxLength={128} />
      <AuthInput label={t('mobileAuth.register.confirmPassword')} placeholder={t('mobileAuth.register.confirmPlaceholder')} value={confirm} onChangeText={setConfirm} password autoComplete="new-password" maxLength={128} onSubmitEditing={submit} />
      {error ? <Text style={styles.error} accessibilityRole="alert">{userMessageText(error)}</Text> : null}
      <PrimaryButton label={busy ? t('register.submitting') : role === 'provider' ? t('mobileAuth.register.submitProvider') : t('register.submitCustomer')} loading={busy} onPress={submit} />
    </View>
    <Pressable accessibilityRole="link" onPress={() => router.replace('/(auth)/login' as Href)}><Text style={styles.login}>{t('register.haveAccount')} <Text style={styles.loginStrong}>{t('register.loginLink')}</Text></Text></Pressable>
  </AuthScreen>;
}

const localStyles = StyleSheet.create({
  language: { marginBottom: spacing.md },
});
