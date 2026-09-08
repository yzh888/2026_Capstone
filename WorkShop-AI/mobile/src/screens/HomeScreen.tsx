import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BrandMark } from '@/src/components/BrandMark';
import { PrimaryButton } from '@/src/components/Buttons';
import { useAuth } from '@/src/context/AuthContext';
import { colors, radius, spacing } from '@/src/theme';

export default function HomeScreen() {
  const { user, logout } = useAuth(); const [busy, setBusy] = useState(false);
  const isProvider = user?.roles.includes('provider');
  const signOut = async () => { setBusy(true); try { await logout(); } finally { setBusy(false); } };
  return <SafeAreaView style={styles.safe}><View style={styles.container}>
    <BrandMark />
    <View style={styles.card}><View style={styles.icon}><MaterialIcons name={isProvider ? 'handyman' : 'home-repair-service'} size={34} color={colors.primary} /></View><Text style={styles.eyebrow}>{isProvider ? 'PROVIDER HOME' : 'CUSTOMER HOME'}</Text><Text style={styles.title}>Welcome, {user?.displayName}</Text><Text style={styles.copy}>Your mobile workspace is ready. More Workshop AI tools will arrive in a later phase.</Text><View style={styles.role}><Text style={styles.roleLabel}>Current role</Text><Text style={styles.roleValue}>{isProvider ? 'Service Provider' : 'Customer'}</Text></View></View>
    <PrimaryButton label={busy ? 'Logging out…' : 'Log out'} loading={busy} onPress={signOut} />
  </View></SafeAreaView>;
}
const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background }, container: { flex: 1, justifyContent: 'space-between', padding: spacing.lg }, card: { alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, backgroundColor: colors.surface, padding: spacing.xl, shadowColor: '#26312F', shadowOpacity: 0.08, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 3 }, icon: { width: 72, height: 72, alignItems: 'center', justifyContent: 'center', borderRadius: 24, backgroundColor: colors.primarySoft, marginBottom: spacing.lg }, eyebrow: { color: colors.accent, fontSize: 12, fontWeight: '900', letterSpacing: 1.3 }, title: { color: colors.text, fontSize: 28, fontWeight: '900', textAlign: 'center', marginTop: spacing.sm }, copy: { color: colors.muted, fontSize: 15, lineHeight: 23, textAlign: 'center', marginTop: spacing.sm }, role: { alignSelf: 'stretch', marginTop: spacing.xl, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.border }, roleLabel: { color: colors.muted, fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.8 }, roleValue: { color: colors.primary, fontSize: 17, fontWeight: '800', marginTop: 4 },
});
