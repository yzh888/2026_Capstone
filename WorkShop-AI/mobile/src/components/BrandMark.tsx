import { StyleSheet, Text, View } from 'react-native';
import { colors, radius } from '@/src/theme';

export function BrandMark({ light = false }: { light?: boolean }) {
  return <View style={styles.row}><View style={[styles.mark, light && styles.lightMark]}><View style={styles.dot} /><View style={styles.bar} /></View><Text style={[styles.name, light && styles.lightText]}>Workshop AI</Text></View>;
}
const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 }, mark: { width: 38, height: 38, borderRadius: radius.sm, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }, lightMark: { backgroundColor: colors.surface }, dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.accent, marginBottom: 3 }, bar: { width: 18, height: 6, borderRadius: 3, backgroundColor: colors.primarySoft }, name: { color: colors.text, fontSize: 19, fontWeight: '800', letterSpacing: -0.4 }, lightText: { color: colors.white },
});
