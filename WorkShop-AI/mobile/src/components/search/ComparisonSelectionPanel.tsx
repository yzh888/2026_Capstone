import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { colors, radius, spacing } from '@/src/theme';
import type { SearchResult } from '@/src/types/search';

type Props = {
  services: SearchResult[];
  onRemove(id: string): void;
  onClear(): void;
  onStart(): void;
  onLayout?(event: LayoutChangeEvent): void;
  onButtonLayout?(event: LayoutChangeEvent): void;
};

export function ComparisonSelectionPanel({ services, onRemove, onClear, onStart, onLayout, onButtonLayout }: Props) {
  const { t } = useTranslation();
  if (!services.length) return null;
  const disabled = services.length < 2;
  return (
    <View onLayout={onLayout} style={styles.panel} testID="comparison-panel">
      <View style={styles.heading}>
        <Text accessibilityLiveRegion="polite" style={styles.count}>{t('search.selection.count', { selected: services.length })}</Text>
        <Pressable accessibilityRole="button" onPress={onClear} style={styles.clear}>
          <Text style={styles.clearText}>{t('search.selection.clear')}</Text>
        </Pressable>
      </View>
      <View style={styles.tags}>
        {services.map(service => {
          const fullName = [service.title, service.businessName].filter(Boolean).join(' — ');
          return (
            <View key={service.serviceId} style={styles.tag}>
              <Text accessibilityLabel={fullName} numberOfLines={1} style={styles.tagText}>{service.title}</Text>
              <Pressable accessibilityLabel={t('search.selection.removeLabel', { title: fullName })} accessibilityRole="button" onPress={() => onRemove(service.serviceId)} style={styles.remove}>
                <MaterialIcons color={colors.primary} name="close" size={17} />
              </Pressable>
            </View>
          );
        })}
      </View>
      {disabled ? <Text style={styles.hint}>{t('search.selection.oneMore')}</Text> : null}
      <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onLayout={onButtonLayout} onPress={onStart} style={[styles.start, disabled && styles.startDisabled]}>
        <Text style={[styles.startText, disabled && styles.startTextDisabled]}>{t('search.selection.start')}</Text>
      </Pressable>
    </View>
  );
}

export function FloatingComparisonEntry({ count, onStart, bottom, onLayout }: { count: number; onStart(): void; bottom: number; onLayout(event: LayoutChangeEvent): void }) {
  const { t } = useTranslation();
  return (
    <View onLayout={onLayout} style={[styles.floating, { bottom }]} testID="comparison-floating-entry">
      <Text style={[styles.count, styles.floatingCount]}>{t('search.selection.count', { selected: count })}</Text>
      <Pressable accessibilityRole="button" onPress={onStart} style={[styles.start, styles.floatingStart]}>
        <Text style={styles.startText}>{t('search.selection.start')}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing.sm, marginBottom: spacing.md, gap: spacing.xs },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  count: { color: colors.text, fontSize: 13, fontWeight: '800' },
  clear: { minHeight: 44, paddingHorizontal: spacing.xs, justifyContent: 'center' },
  clearText: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  tag: { flexDirection: 'row', alignItems: 'center', maxWidth: '48%', flexShrink: 1, borderRadius: radius.pill, backgroundColor: colors.primarySoft, paddingLeft: spacing.sm },
  tagText: { color: colors.text, fontSize: 12, fontWeight: '600', flexShrink: 1, maxWidth: 160 },
  remove: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  hint: { color: colors.muted, fontSize: 12, lineHeight: 18 },
  start: { minHeight: 48, backgroundColor: colors.primary, borderRadius: radius.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, alignItems: 'center', justifyContent: 'center' },
  startText: { color: colors.white, fontSize: 13, fontWeight: '800', textAlign: 'center' },
  startDisabled: { backgroundColor: colors.primarySoft },
  startTextDisabled: { color: colors.primary },
  floating: { position: 'absolute', left: spacing.md, right: spacing.md, padding: spacing.sm, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  floatingCount: { flexShrink: 1 },
  floatingStart: { flex: 1 },
});
