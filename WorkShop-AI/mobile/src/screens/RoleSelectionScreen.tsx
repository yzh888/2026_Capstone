import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router, type Href } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AuthScreen } from '@/src/components/AuthScreen';
import { colors, radius, spacing } from '@/src/theme';

function RoleCard({ icon, title, copy, role }: { icon: keyof typeof MaterialIcons.glyphMap; title: string; copy: string; role: 'customer' | 'provider' }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={`Register as ${title}`} onPress={() => router.push(`/(auth)/register?role=${role}` as Href)} style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}>
    <View style={styles.icon}><MaterialIcons name={icon} size={26} color={colors.primary} /></View><View style={styles.cardCopy}><Text style={styles.cardTitle}>{title}</Text><Text style={styles.copy}>{copy}</Text></View><MaterialIcons name="arrow-forward" size={22} color={colors.primary} />
  </Pressable>;
}
export default function RoleSelectionScreen() {
  return <AuthScreen compact><Pressable accessibilityRole="button" accessibilityLabel="Back to login" onPress={() => router.back()} style={styles.back}><MaterialIcons name="arrow-back" size={22} color={colors.text} /></Pressable>
    <Text style={styles.eyebrow}>CREATE YOUR ACCOUNT</Text><Text style={styles.title}>How will you use Workshop AI?</Text><Text style={styles.intro}>Choose the path that best fits you. You can finish the rest of your profile later.</Text>
    <View style={styles.cards}><RoleCard role="customer" icon="home-repair-service" title="Customer" copy="I need help from trusted local professionals." /><RoleCard role="provider" icon="handyman" title="Service Provider" copy="I offer professional services to local customers." /></View>
    <Pressable accessibilityRole="link" onPress={() => router.replace('/(auth)/login' as Href)}><Text style={styles.login}>Already registered? <Text style={styles.loginStrong}>Log in</Text></Text></Pressable>
  </AuthScreen>;
}
const styles = StyleSheet.create({
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, marginBottom: spacing.lg }, eyebrow: { color: colors.accent, fontSize: 12, fontWeight: '900', letterSpacing: 1.4 }, title: { maxWidth: 330, color: colors.text, fontSize: 31, lineHeight: 37, fontWeight: '900', letterSpacing: -1, marginTop: spacing.xs }, intro: { color: colors.muted, fontSize: 15, lineHeight: 23, marginTop: spacing.sm }, cards: { gap: spacing.md, marginTop: spacing.xl }, card: { minHeight: 118, flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, backgroundColor: colors.surface }, cardPressed: { borderColor: colors.primary, backgroundColor: colors.primarySoft }, icon: { width: 50, height: 50, alignItems: 'center', justifyContent: 'center', borderRadius: 16, backgroundColor: colors.primarySoft }, cardCopy: { flex: 1, gap: 4 }, cardTitle: { color: colors.text, fontSize: 18, fontWeight: '800' }, copy: { color: colors.muted, fontSize: 14, lineHeight: 20 }, login: { color: colors.muted, textAlign: 'center', marginTop: spacing.xl }, loginStrong: { color: colors.primary, fontWeight: '800' },
});
