import { loginStyles as styles } from '@/src/styles';
import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { AuthInput } from '@/src/components/AuthInput';
import { AuthScreen } from '@/src/components/AuthScreen';
import { GoogleButton, PrimaryButton } from '@/src/components/Buttons';
import { LanguageSelector } from '@/src/components/LanguageSelector';
import { useAuth } from '@/src/context/AuthContext';
import { obtainGoogleIdToken } from '@/src/auth/google';
import { formatLocale } from '@/src/i18n';
import { spacing } from '@/src/theme';
import { messageForError, userMessageText, type UserMessage } from '@/src/utils/errors';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export default function LoginScreen() {
  const { t } = useTranslation();
  const { login, loginWithGoogle } = useAuth();
  // The error is kept as a key or error object so a visible message follows a language change.
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [error, setError] = useState<UserMessage | null>(null); const [busy, setBusy] = useState(false);
  const submit = async () => {
    setError(null);
    if (!email.trim()) return setError({ key: 'mobileAuth.validation.emailRequired' });
    if (!emailPattern.test(email.trim())) return setError({ key: 'errors.field.email' });
    if (!password) return setError({ key: 'mobileAuth.validation.passwordRequired' });
    setBusy(true);
    try { await login({ email: email.trim(), password }); }
    catch (caught) { setError({ error: caught }); }
    finally { setBusy(false); }
  };
  const submitGoogle = async () => {
  // iOS auth has not been implemented
  if (Platform.OS !== 'android') {
    Alert.alert(
      t('mobileAuth.login.googleUnavailableTitle'),
      t('mobileAuth.login.googleUnavailableMessage'),
    );
    return;
  }

  setError(null);
  setBusy(true);

  try {
    const idToken = await obtainGoogleIdToken();

    if (!idToken) {
      return;
    }

    await loginWithGoogle(idToken);
  } catch (caught) {
    setError({ error: caught });

    Alert.alert(
      t('oauth.failedTitle'),
      messageForError(caught),
    );
  } finally {
    setBusy(false);
  }
};
  const upper = (text: string) => text.toLocaleUpperCase(formatLocale());
  return <AuthScreen>
    <View style={localStyles.language}><LanguageSelector /></View>
    <View style={styles.heading}><Text style={styles.eyebrow}>{upper(t('mobileAuth.login.eyebrow'))}</Text><Text style={styles.title}>{t('mobileAuth.login.title')}</Text><Text style={styles.copy}>{t('mobileAuth.login.copy')}</Text></View>
    <View style={styles.form}>
      <GoogleButton onPress={submitGoogle} />
      <View style={styles.divider}><View style={styles.line} /><Text style={styles.or}>{upper(t('mobileAuth.login.orEmail'))}</Text><View style={styles.line} /></View>
      <AuthInput label={t('login.email')} placeholder={t('login.emailPlaceholder')} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" returnKeyType="next" />
      <AuthInput label={t('login.password')} placeholder={t('login.passwordPlaceholder')} value={password} onChangeText={setPassword} password autoComplete="current-password" returnKeyType="done" onSubmitEditing={submit} />
      {error ? <Text style={styles.error} accessibilityRole="alert">{userMessageText(error)}</Text> : null}
      <PrimaryButton label={busy ? t('mobileAuth.login.submitting') : t('login.submit')} loading={busy} onPress={submit} />
    </View>
    <View style={styles.switchRow}><Text style={styles.switchText}>{t('mobileAuth.login.newHere')}</Text><Pressable accessibilityRole="link" onPress={() => router.push('/(auth)/role-selection' as Href)}><Text style={styles.link}>{t('mobileAuth.login.createAccount')}</Text></Pressable></View>
  </AuthScreen>;
}

const localStyles = StyleSheet.create({
  language: { marginBottom: spacing.md },
});
