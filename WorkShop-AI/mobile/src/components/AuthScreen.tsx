import type { PropsWithChildren } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, spacing } from '@/src/theme';
import { BrandMark } from './BrandMark';

export function AuthScreen({ children, compact = false }: PropsWithChildren<{ compact?: boolean }>) {
  return <SafeAreaView style={styles.safe} edges={['top']}>
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" bounces={false}>
        <View style={[styles.hero, compact && styles.compactHero]}><BrandMark light /><View style={styles.art}><View style={styles.sun} /><View style={styles.house}><View style={styles.roof} /><View style={styles.door} /></View><View style={styles.person} /></View></View>
        <View style={styles.sheet}>{children}</View>
      </ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}
const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.primary }, flex: { flex: 1 }, scroll: { flexGrow: 1, backgroundColor: colors.background }, hero: { height: 245, overflow: 'hidden', backgroundColor: colors.primary, padding: spacing.lg }, compactHero: { height: 180 }, art: { position: 'absolute', width: 210, height: 150, right: 18, bottom: 5 }, sun: { position: 'absolute', width: 48, height: 48, borderRadius: 24, right: 8, top: 8, backgroundColor: '#EFB56E' }, house: { position: 'absolute', width: 124, height: 78, right: 22, bottom: 12, borderRadius: radius.sm, backgroundColor: colors.surface }, roof: { position: 'absolute', width: 108, height: 58, left: 8, top: -30, backgroundColor: '#A8BBAA', transform: [{ rotate: '45deg' }] }, door: { position: 'absolute', width: 30, height: 46, left: 47, bottom: 0, borderTopLeftRadius: 7, borderTopRightRadius: 7, backgroundColor: colors.accent }, person: { position: 'absolute', width: 46, height: 78, left: 13, bottom: 5, borderRadius: 24, backgroundColor: '#DFA17C' }, sheet: { flex: 1, marginTop: -26, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, backgroundColor: colors.background, paddingHorizontal: spacing.lg, paddingTop: spacing.xl, paddingBottom: spacing.xxl },
});
