import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';
import { colors, radius, spacing } from '@/src/theme';

export function PrimaryButton({ label, loading, disabled, onPress }: { label: string; loading?: boolean; disabled?: boolean; onPress(): void }) {
  const inactive = disabled || loading;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={inactive} onPress={onPress} style={({ pressed }) => [styles.primary, pressed && styles.pressed, inactive && styles.disabled]}>{loading ? <ActivityIndicator color={colors.white} /> : <Text style={styles.primaryText}>{label}</Text>}</Pressable>;
}
export function GoogleButton({ onPress }: { onPress(): void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel="Continue with Google" onPress={onPress} style={({ pressed }) => [styles.google, pressed && styles.googlePressed]}><MaterialIcons name="g-mobiledata" size={31} color="#4285F4" /><Text style={styles.googleText}>Continue with Google</Text></Pressable>;
}
const styles = StyleSheet.create({
  primary: { minHeight: 56, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md, backgroundColor: colors.primary, paddingHorizontal: spacing.lg }, pressed: { backgroundColor: colors.primaryPressed }, disabled: { opacity: 0.55 }, primaryText: { color: colors.white, fontSize: 16, fontWeight: '800' }, google: { minHeight: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.surface, paddingHorizontal: spacing.md }, googlePressed: { backgroundColor: colors.primarySoft }, googleText: { color: colors.text, fontSize: 15, fontWeight: '700' },
});
