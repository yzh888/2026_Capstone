import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import i18n from '@/src/i18n';
import { colors, radius, spacing } from '@/src/theme';
import type { SearchResult } from '@/src/types/search';
import { formatDistanceKm, formatMoney } from '@/src/utils/format';
import {
  subscribeComparison,
  selectedComparisonServices,
  setComparisonSelection,
} from '@/src/utils/searchComparison';
import { categoryLabel, formatRating, upperText, verificationLabel } from '@/src/utils/searchText';

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function provided(value: string | number | null | undefined) {
  return value === null || value === undefined || value === '' ? i18n.t('search.comparison.notProvided') : String(value);
}

function areaLabel(service: SearchResult) {
  const location = service.matchedLocation;
  if (!location) return i18n.t('search.comparison.noDistanceInfo');
  return [location.district, location.city].filter(Boolean).join(', ') || i18n.t('search.comparison.notProvided');
}

function ratingText(service: SearchResult) {
  if (service.ratingCount <= 0) return i18n.t('search.comparison.notProvided');
  return i18n.t('search.comparison.ratingValue', { average: formatRating(service.ratingAverage), total: service.ratingCount });
}

export default function CustomerServiceComparisonScreen() {
  const { t } = useTranslation();
  const context = firstValue(useLocalSearchParams<{ context?: string | string[] }>().context) ?? '';
  const tabBarHeight = useBottomTabBarHeight();
  const insets = useSafeAreaInsets();
  const [, setRevision] = useState(0);
  useEffect(() => subscribeComparison(() => setRevision(value => value + 1)), []);
  const services = selectedComparisonServices(context);
  const bottomPadding = tabBarHeight + Math.max(insets.bottom, spacing.md) + spacing.xl;

  const remove = (serviceId: string) => {
    setComparisonSelection(context, services.filter((service) => service.serviceId !== serviceId).map((service) => service.serviceId));
    setRevision((value) => value + 1);
  };

  if (services.length < 2) {
    return <SafeAreaView edges={['top']} style={styles.safe}><View style={styles.empty}><MaterialIcons color={colors.primary} name="compare-arrows" size={38} /><Text style={styles.emptyTitle}>{t('search.mobile.comparison.emptyTitle')}</Text><Text style={styles.emptyCopy}>{t('search.mobile.comparison.emptyBody')}</Text>{services.length ? <Pressable accessibilityRole="button" onPress={() => setComparisonSelection(context, [])}><Text style={styles.clear}>{t('search.selection.clear')}</Text></Pressable> : null}<Pressable onPress={() => router.back()} style={styles.primaryButton}><Text style={styles.primaryButtonText}>{t('search.mobile.comparison.backToResults')}</Text></Pressable></View></SafeAreaView>;
  }

  return <SafeAreaView edges={['top']} style={styles.safe}><ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottomPadding }]} showsVerticalScrollIndicator={false}>
    <View style={styles.header}><Pressable accessibilityLabel={t('search.comparison.backToSearchResults')} hitSlop={10} onPress={() => router.back()}><MaterialIcons color={colors.text} name="arrow-back" size={26} /></Pressable><View style={styles.headerCopy}><Text style={styles.eyebrow}>{upperText(t('search.comparison.eyebrow'))}</Text><Text style={styles.title}>{t('search.comparison.title')}</Text><Text style={styles.subtitle}>{t('search.comparison.summary', { selected: services.length })}</Text></View></View>
    <View style={styles.clearRow}><Text style={styles.selected}>{t('search.mobile.comparison.selectedCount', { count: services.length })}</Text><Pressable onPress={() => { setComparisonSelection(context, []); setRevision((value) => value + 1); }}><Text style={styles.clear}>{t('search.comparison.clearSelection')}</Text></Pressable></View>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.cards}>{services.map((service) => <View key={service.serviceId} style={styles.card}>
      <View style={styles.cardHeading}><View><Text style={styles.business}>{provided(service.businessName)}</Text><Text style={styles.service}>{provided(service.title)}</Text></View><Pressable accessibilityLabel={t('search.mobile.comparison.removeService', { title: service.title })} hitSlop={8} onPress={() => remove(service.serviceId)}><MaterialIcons color={colors.muted} name="close" size={22} /></Pressable></View>
      <Fact label={t('search.comparison.category')} value={service.categoryName ? categoryLabel(service.categoryName, service.categorySlug) : provided(service.categoryName)} /><Fact label={t('search.comparison.listedPrice')} value={formatMoney(service.priceMinor, service.currency)} /><Fact label={t('search.comparison.description')} value={provided(service.description)} /><Fact label={t('search.comparison.rating')} value={ratingText(service)} /><Fact label={t('search.comparison.verification')} value={verificationLabel(service.verificationStatus)} /><Fact label={t('search.comparison.distance')} value={service.distanceKm === null ? t('search.comparison.notCalculated') : formatDistanceKm(service.distanceKm)} /><Fact label={t('search.comparison.matchedArea')} value={areaLabel(service)} />
      <Pressable onPress={() => router.push({ pathname: '/provider-service', params: { providerId: service.providerId, serviceId: service.serviceId } })} style={styles.secondaryButton}><Text style={styles.secondaryButtonText}>{t('search.comparison.viewFullDetails')}</Text></Pressable>
      <Pressable onPress={() => router.push({ pathname: '/provider-service', params: { providerId: service.providerId, serviceId: service.serviceId, requestQuote: '1' } })} style={styles.primaryButton}><Text style={styles.primaryButtonText}>{t('search.comparison.chooseService')}</Text></Pressable>
    </View>)}</ScrollView>
  </ScrollView></SafeAreaView>;
}

function Fact({ label, value }: { label: string; value: string }) {
  // Upper-cased in code (not with textTransform) so Turkish letters such as "i" become "İ".
  return <View style={styles.fact}><Text style={styles.factLabel}>{upperText(label)}</Text><Text style={styles.factValue}>{value}</Text></View>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background }, content: { padding: spacing.md }, header: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' }, headerCopy: { flex: 1 }, eyebrow: { color: colors.accent, fontSize: 10, fontWeight: '900', letterSpacing: 1.1 }, title: { color: colors.text, fontSize: 26, fontWeight: '900', marginTop: 3 }, subtitle: { color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: spacing.xs }, clearRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: spacing.lg }, selected: { color: colors.muted, fontSize: 12, fontWeight: '700' }, clear: { color: colors.primary, fontSize: 13, fontWeight: '800' }, cards: { gap: spacing.md, paddingVertical: spacing.md }, card: { width: 300, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, backgroundColor: colors.surface, padding: spacing.md }, cardHeading: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm, paddingBottom: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border }, business: { color: colors.text, fontSize: 17, fontWeight: '900' }, service: { color: colors.muted, fontSize: 13, fontWeight: '700', marginTop: 3 }, fact: { paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border }, factLabel: { color: colors.muted, fontSize: 10, fontWeight: '800', letterSpacing: .5 }, factValue: { color: colors.text, fontSize: 13, lineHeight: 19, marginTop: 3 }, primaryButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md, backgroundColor: colors.primary, marginTop: spacing.sm, paddingHorizontal: spacing.md }, primaryButtonText: { color: colors.white, fontSize: 13, fontWeight: '800' }, secondaryButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.primary, borderRadius: radius.md, marginTop: spacing.md, paddingHorizontal: spacing.md }, secondaryButtonText: { color: colors.primary, fontSize: 13, fontWeight: '800' }, empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl }, emptyTitle: { color: colors.text, fontSize: 20, fontWeight: '900', marginTop: spacing.md }, emptyCopy: { color: colors.muted, fontSize: 14, lineHeight: 20, marginTop: spacing.xs, textAlign: 'center' },
});
