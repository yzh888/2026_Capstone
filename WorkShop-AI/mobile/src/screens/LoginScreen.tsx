import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { AuthInput } from '@/src/components/AuthInput';
import { AuthScreen } from '@/src/components/AuthScreen';
import { GoogleButton, PrimaryButton } from '@/src/components/Buttons';
import { useAuth } from '@/src/context/AuthContext';
import { colors, spacing } from '@/src/theme';
import { obtainGoogleIdToken } from '@/src/auth/google';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export default function LoginScreen() {
  const { login, loginWithGoogle } = useAuth();
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const submit = async () => {
    setError('');
    if (!email.trim()) return setError('Email is required.');
    if (!emailPattern.test(email.trim())) return setError('Enter a valid email address.');
    if (!password) return setError('Password is required.');
    setBusy(true);
    try { await login({ email: email.trim(), password }); }
    catch (caught) { setError(caught instanceof Error ? caught.message : 'Unable to log in. Please try again.'); }
    finally { setBusy(false); }
  };
  const submitGoogle = async () => {
  // iOS auth has not been implemented
  if (Platform.OS !== 'android') {
    Alert.alert(
      'Not available yet',
      'Google sign-in is currently being tested on Android only.',
    );
    return;
  }

  setError('');
  setBusy(true);

  try {
    const idToken = await obtainGoogleIdToken();

    if (!idToken) {
      return;
    }

    await loginWithGoogle(idToken);
  } catch (caught) {
    const message =
      caught instanceof Error
        ? caught.message
        : 'Unable to sign in with Google.';

    setError(message);

    Alert.alert(
      'Google sign-in failed',
      message,
    );
  } finally {
    setBusy(false);
  }
};
  return <AuthScreen>
    <View style={styles.heading}><Text style={styles.eyebrow}>WELCOME BACK</Text><Text style={styles.title}>Good to see you.</Text><Text style={styles.copy}>Sign in to keep your local service work moving.</Text></View>
    <View style={styles.form}>
      <GoogleButton onPress={submitGoogle} />
      <View style={styles.divider}><View style={styles.line} /><Text style={styles.or}>OR CONTINUE WITH EMAIL</Text><View style={styles.line} /></View>
      <AuthInput label="Email address" placeholder="you@example.com" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" returnKeyType="next" />
      <AuthInput label="Password" placeholder="Enter your password" value={password} onChangeText={setPassword} password autoComplete="current-password" returnKeyType="done" onSubmitEditing={submit} />
      {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
      <PrimaryButton label={busy ? 'Logging in…' : 'Log in'} loading={busy} onPress={submit} />
    </View>
    <View style={styles.switchRow}><Text style={styles.switchText}>New to Workshop AI?</Text><Pressable accessibilityRole="link" onPress={() => router.push('/(auth)/role-selection' as Href)}><Text style={styles.link}>Create account</Text></Pressable></View>
  </AuthScreen>;
}
const styles = StyleSheet.create({
  heading: { gap: spacing.xs, marginBottom: spacing.lg }, eyebrow: { color: colors.accent, fontSize: 12, fontWeight: '900', letterSpacing: 1.4 }, title: { color: colors.text, fontSize: 34, lineHeight: 40, fontWeight: '900', letterSpacing: -1.2 }, copy: { color: colors.muted, fontSize: 16, lineHeight: 24 }, form: { gap: spacing.md }, divider: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginVertical: 2 }, line: { flex: 1, height: 1, backgroundColor: colors.border }, or: { color: colors.muted, fontSize: 10, fontWeight: '800', letterSpacing: 0.7 }, error: { color: colors.error, backgroundColor: colors.errorSoft, borderRadius: 10, padding: 12, fontSize: 13, lineHeight: 19 }, switchRow: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.lg }, switchText: { color: colors.muted, fontSize: 14 }, link: { color: colors.primary, fontSize: 14, fontWeight: '800' },
});
