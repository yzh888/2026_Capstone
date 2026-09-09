import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AuthInput } from '@/src/components/AuthInput';
import { AuthScreen } from '@/src/components/AuthScreen';
import { PrimaryButton } from '@/src/components/Buttons';
import { useAuth } from '@/src/context/AuthContext';
import { colors, spacing } from '@/src/theme';
import type { RegistrationRole } from '@/src/types/auth';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export default function RegisterScreen() {
  const params = useLocalSearchParams<{ role?: string }>();
  const role: RegistrationRole = params.role === 'provider' ? 'provider' : 'customer';
  const { register } = useAuth();
  const [name, setName] = useState(''); const [businessName, setBusinessName] = useState(''); const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [confirm, setConfirm] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const submit = async () => {
    setError('');
    if (name.trim().length < 2) return setError('Name must contain at least 2 characters.');
    if (role === 'provider' && businessName.trim().length < 2) return setError('Business name must contain at least 2 characters.');
    if (!emailPattern.test(email.trim())) return setError('Enter a valid email address.');
    if (password.length < 12) return setError('Password must contain at least 12 characters.');
    if (password.length > 128) return setError('Password must contain at most 128 characters.');
    if (password !== confirm) return setError('Passwords do not match.');
    setBusy(true);
    try { await register({ name: name.trim(), email: email.trim(), password }, role, businessName); }
    catch (caught) { setError(caught instanceof Error ? caught.message : 'Unable to create your account.'); }
    finally { setBusy(false); }
  };
  return <AuthScreen compact>
    <Pressable accessibilityRole="button" accessibilityLabel="Back to role selection" onPress={() => router.back()} style={styles.back}><MaterialIcons name="arrow-back" size={22} color={colors.text} /></Pressable>
    <Text style={styles.eyebrow}>{role === 'provider' ? 'SERVICE PROVIDER' : 'CUSTOMER'}</Text><Text style={styles.title}>Create your account</Text><Text style={styles.copy}>{role === 'provider' ? 'Start with the essentials. Your full provider profile can be completed later.' : 'Join your local service community in a few quick steps.'}</Text>
    <View style={styles.form}>
      <AuthInput label="Name" placeholder="User name" value={name} onChangeText={setName} autoCapitalize="words" autoComplete="name" maxLength={120} />
      {role === 'provider' ? <AuthInput label="Business name" placeholder="Your service or business name" value={businessName} onChangeText={setBusinessName} autoCapitalize="words" maxLength={160} /> : null}
      <AuthInput label="Email address" placeholder="you@example.com" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" maxLength={320} />
      <AuthInput label="Password" placeholder="12–128 characters" value={password} onChangeText={setPassword} password autoComplete="new-password" maxLength={128} />
      <AuthInput label="Confirm password" placeholder="Enter your password again" value={confirm} onChangeText={setConfirm} password autoComplete="new-password" maxLength={128} onSubmitEditing={submit} />
      {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
      <PrimaryButton label={busy ? 'Creating account…' : `Create ${role} account`} loading={busy} onPress={submit} />
    </View>
    <Pressable accessibilityRole="link" onPress={() => router.replace('/(auth)/login' as Href)}><Text style={styles.login}>Already have an account? <Text style={styles.loginStrong}>Log in</Text></Text></Pressable>
  </AuthScreen>;
}
const styles = StyleSheet.create({
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, marginBottom: spacing.md }, eyebrow: { color: colors.accent, fontSize: 12, fontWeight: '900', letterSpacing: 1.4 }, title: { color: colors.text, fontSize: 32, fontWeight: '900', letterSpacing: -1, marginTop: 4 }, copy: { color: colors.muted, fontSize: 15, lineHeight: 22, marginTop: spacing.xs }, form: { gap: spacing.md, marginTop: spacing.lg }, error: { color: colors.error, backgroundColor: colors.errorSoft, borderRadius: 10, padding: 12, fontSize: 13, lineHeight: 19 }, login: { color: colors.muted, textAlign: 'center', marginTop: spacing.lg }, loginStrong: { color: colors.primary, fontWeight: '800' },
});
