import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { router, type Href } from 'expo-router';
import type { ComponentProps } from 'react';
import { useCallback, useRef, useState } from 'react';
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
  const { user } = useAuth(); const [summary, setSummary] = useState<Summary | null>(null), [refreshing, setRefreshing] = useState(false), [error, setError] = useState(''); const refreshFlight = useRef(false);
  const live = useRef(false);
  useFocusEffect(useCallback(() => {
    live.current = true;
    let current = true;
    loadSummary().then(next => { if (current && next.provider.userId === user?.id) { setSummary(next); setError(''); } }).catch(() => current && setError('Unable to refresh dashboard.')).finally(() => current && setRefreshing(false));
    return () => { current = false; live.current = false; };
  }, [user?.id]));
  const refresh = async () => { if (refreshFlight.current) return; refreshFlight.current = true; setRefreshing(true); setError(''); try { const next = await loadSummary(true); if (live.current && next.provider.userId === user?.id) setSummary(next); } catch { if (live.current) setError('Unable to refresh dashboard.'); } finally { refreshFlight.current = false; if (live.current) setRefreshing(false); } };
  const name = user?.displayName?.trim().split(/\s+/)[0] || 'Provider';
  return <SafeAreaView edges={['top']} style={styles.safe}><ScrollView contentContainerStyle={[styles.content, { paddingBottom: tabBarHeight + spacing.xl }]} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.primary} />}><View style={styles.hero}><View style={styles.heroAccent} /><Text style={styles.heroEyebrow}>PROVIDER WORKSPACE</Text><Text style={styles.heroTitle}>Welcome, {name}</Text><Text style={styles.heroCopy}>Manage your business presence and the work sent directly to you.</Text></View>{error ? <Text style={{ color: colors.error }}>{error}</Text> : null}{summary && <ProviderGettingStarted provider={summary.provider} activeTotal={summary.activeTotal} services={summary.services} />}<View style={styles.section}><Text style={styles.sectionTitle}>Profile setup</Text><Pressable accessibilityRole="button" onPress={() => router.push('/(provider)/profile')} style={({ pressed }) => [styles.card, pressed && styles.actionCardPressed]}><View style={styles.profileSetupRow}><View style={styles.iconTile}><MaterialIcons color={colors.primary} name="storefront" size={25} /></View><View style={styles.grow}><Text style={styles.cardTitle}>Manage your business profile</Text><Text style={styles.cardCopy}>Update your details, service areas, media and availability.</Text></View><MaterialIcons color={colors.primary} name="arrow-forward" size={22} /></View></Pressable></View><View style={styles.section}><Text style={styles.sectionTitle}>Quick actions</Text><View style={styles.actionGrid}><Action icon="add-business" label="Add Service" href="/(provider)/services" /><Action icon="design-services" label="Manage Services" href="/(provider)/services" /><Action icon="event-note" label="View Bookings" href={{ pathname: '/(provider)/jobs', params: { tab: 'bookings' } }} /><Action icon="inbox" label="View Requests" href={{ pathname: '/(provider)/jobs', params: { tab: 'requests' } }} /></View></View><View style={styles.section}><Text style={styles.sectionTitle}>Overview</Text><View style={styles.overviewGrid}><Overview value={summary ? String(summary.activeServices) : '—'} label="Active Services" /><Overview value={summary ? String(summary.pendingRequests) : '—'} label="Pending Requests" /><Overview value={!summary ? '—' : summary.hasAvailability ? 'Open' : 'Set hours'} label="Availability" /></View></View></ScrollView></SafeAreaView>;
}
