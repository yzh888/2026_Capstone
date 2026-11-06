import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { router, type Href } from 'expo-router';
import type { ComponentProps } from 'react';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { ProviderGettingStarted } from '@/src/components/onboarding/GettingStarted';
import type { ProviderProfile, Service } from '@/src/types/marketplace';
import { providerApi } from '@/src/api/provider';
import { serviceRequestsApi } from '@/src/api/serviceRequests';
import { useAuth } from '@/src/context/AuthContext';
import { providerScreenStyles as styles } from '@/src/styles/provider/screens';
import { colors, spacing } from '@/src/theme';
import { formatNumber } from '@/src/utils/format';

type Icon = ComponentProps<typeof MaterialIcons>['name'];
type Summary = { activeServices: number; pendingRequests: number; hasAvailability: boolean; provider: ProviderProfile; activeTotal: number | null; services: Service[] };
const loadSummary = async (force = false): Promise<Summary> => {
  const [workspace, requests] = await Promise.all([providerApi.workspace(force), serviceRequestsApi.list({ page: 1, limit: 50 })]);
  return { activeServices: workspace.services.filter(item => item.status === 'active').length, pendingRequests: requests.serviceRequests.filter(item => ['open', 'matched'].includes(item.status)).length, hasAvailability: workspace.availability.some(item => item.isAvailable), provider: workspace.provider, services: workspace.services, activeTotal: workspace.servicesPagination?.total ?? (workspace.services.length ? workspace.services.length : null) };
};
function Action({ icon, label, href }: { icon: Icon; label: string; href: Href }) { return <Pressable accessibilityRole="button" onPress={() => router.push(href)} style={({ pressed }) => [styles.actionCard, pressed && styles.actionCardPressed]}><MaterialIcons color={colors.primary} name={icon} size={27} /><Text style={styles.actionLabel}>{label}</Text></Pressable>; }
function Overview({ value, label }: { value: string; label: string }) { return <View style={styles.overviewCard}><Text style={styles.overviewValue}>{value}</Text><Text style={styles.overviewLabel}>{label}</Text></View>; }
export default function ProviderDashboardScreen() {
  const { user } = useAuth();
  return user ? <ProviderDashboard key={user.id} /> : null;
}
function ProviderDashboard() {
  const tabBarHeight = useBottomTabBarHeight();
  const { t } = useTranslation();
  const { user } = useAuth(); const [summary, setSummary] = useState<Summary | null>(null), [refreshing, setRefreshing] = useState(false), [refreshFailed, setRefreshFailed] = useState(false); const refreshFlight = useRef(false);
  const live = useRef(false);
  useFocusEffect(useCallback(() => {
    live.current = true;
    let current = true;
    loadSummary().then(next => { if (current && next.provider.userId === user?.id) { setSummary(next); setRefreshFailed(false); } }).catch(() => current && setRefreshFailed(true)).finally(() => current && setRefreshing(false));
    return () => { current = false; live.current = false; };
  }, [user?.id]));
  const refresh = async () => { if (refreshFlight.current) return; refreshFlight.current = true; setRefreshing(true); setRefreshFailed(false); try { const next = await loadSummary(true); if (live.current && next.provider.userId === user?.id) setSummary(next); } catch { if (live.current) setRefreshFailed(true); } finally { refreshFlight.current = false; if (live.current) setRefreshing(false); } };
  const name = user?.displayName?.trim().split(/\s+/)[0] || t('providerWorkspace.mobileDashboard.nameFallback');
  return <SafeAreaView edges={['top']} style={styles.safe}><ScrollView contentContainerStyle={[styles.content, { paddingBottom: tabBarHeight + spacing.xl }]} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.primary} />}><View style={styles.hero}><View style={styles.heroAccent} /><Text style={styles.heroEyebrow}>{t('providerWorkspace.mobile.kicker')}</Text><Text style={styles.heroTitle}>{t('providerWorkspace.mobileDashboard.welcome', { name })}</Text><Text style={styles.heroCopy}>{t('providerWorkspace.mobileDashboard.intro')}</Text></View>{refreshFailed ? <Text style={{ color: colors.error }}>{t('providerWorkspace.mobileDashboard.refreshFailed')}</Text> : null}{summary && <ProviderGettingStarted provider={summary.provider} activeTotal={summary.activeTotal} services={summary.services} />}<View style={styles.section}><Text style={styles.sectionTitle}>{t('providerWorkspace.mobileDashboard.profileSetup')}</Text><Pressable accessibilityRole="button" onPress={() => router.push('/(provider)/profile')} style={({ pressed }) => [styles.card, pressed && styles.actionCardPressed]}><View style={styles.profileSetupRow}><View style={styles.iconTile}><MaterialIcons color={colors.primary} name="storefront" size={25} /></View><View style={styles.grow}><Text style={styles.cardTitle}>{t('providerWorkspace.mobileDashboard.manageProfile')}</Text><Text style={styles.cardCopy}>{t('providerWorkspace.mobileDashboard.manageProfileCopy')}</Text></View><MaterialIcons color={colors.primary} name="arrow-forward" size={22} /></View></Pressable></View><View style={styles.section}><Text style={styles.sectionTitle}>{t('providerWorkspace.dashboard.quickActions')}</Text><View style={styles.actionGrid}><Action icon="add-business" label={t('providerWorkspace.dashboard.addService')} href="/(provider)/services" /><Action icon="design-services" label={t('providerWorkspace.dashboard.manageServices')} href="/(provider)/services" /><Action icon="event-note" label={t('providerWorkspace.mobileDashboard.viewBookings')} href={{ pathname: '/(provider)/jobs', params: { tab: 'bookings' } }} /><Action icon="inbox" label={t('providerWorkspace.dashboard.viewRequests')} href={{ pathname: '/(provider)/jobs', params: { tab: 'requests' } }} /></View></View><View style={styles.section}><Text style={styles.sectionTitle}>{t('providerWorkspace.demandForecast.planningTitle')}</Text><Pressable accessibilityLabel={t('providerWorkspace.demandForecast.openLabel')} accessibilityRole="button" onPress={() => router.push('/(provider)/demand-forecast')} style={({ pressed }) => [styles.card, pressed && styles.actionCardPressed]}><View style={styles.profileSetupRow}><View style={styles.iconTile}><MaterialIcons color={colors.primary} name="insights" size={25} /></View><View style={styles.grow}><Text style={styles.cardTitle}>{t('providerWorkspace.demandForecast.title')}</Text><Text style={styles.cardCopy}>{t('providerWorkspace.demandForecast.entryCopy')}</Text></View><MaterialIcons color={colors.primary} name="arrow-forward" size={22} /></View></Pressable></View><View style={styles.section}><Text style={styles.sectionTitle}>{t('providerWorkspace.mobileDashboard.overview')}</Text><View style={styles.overviewGrid}><Overview value={summary ? formatNumber(summary.activeServices) : '—'} label={t('providerWorkspace.dashboard.activeServices')} /><Overview value={summary ? formatNumber(summary.pendingRequests) : '—'} label={t('providerWorkspace.mobileDashboard.pendingRequests')} /><Overview value={!summary ? '—' : summary.hasAvailability ? t('providerWorkspace.mobileDashboard.availabilityOpen') : t('providerWorkspace.mobileDashboard.setHours')} label={t('providerWorkspace.mobileDashboard.availability')} /></View></View></ScrollView></SafeAreaView>;
}
