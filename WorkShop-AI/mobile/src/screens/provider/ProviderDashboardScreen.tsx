import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { router, type Href } from 'expo-router';
import type { ComponentProps } from 'react';
import { useEffect, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';

import { providerApi } from '@/src/api/provider';
import { serviceRequestsApi } from '@/src/api/serviceRequests';
import { useAuth } from '@/src/context/AuthContext';
import { providerScreenStyles as styles } from '@/src/styles/provider/screens';
import { colors, spacing } from '@/src/theme';

type Icon = ComponentProps<typeof MaterialIcons>['name'];
type Summary = { activeServices: number; pendingRequests: number; hasAvailability: boolean };
let summaryCache: { value: Summary; expiresAt: number } | null = null;
let summaryFlight: Promise<Summary> | null = null;
const loadSummary = (force = false) => {
  if (!force && summaryCache && summaryCache.expiresAt > Date.now()) return Promise.resolve(summaryCache.value);
  if (summaryFlight) return summaryFlight;
  summaryFlight = Promise.all([providerApi.workspace(force), serviceRequestsApi.list({ page: 1, limit: 50 })]).then(([workspace, requests]) => {
    const value = { activeServices: workspace.services.filter((item) => item.status === 'active').length, pendingRequests: requests.serviceRequests.filter((item) => ['open', 'matched'].includes(item.status)).length, hasAvailability: workspace.availability.some((item) => item.isAvailable) };
    summaryCache = { value, expiresAt: Date.now() + 45_000 }; return value;
  }).finally(() => { summaryFlight = null; });
  return summaryFlight;
};
function Action({ icon, label, href }: { icon: Icon; label: string; href: Href }) { return <Pressable accessibilityRole="button" onPress={() => router.push(href)} style={({ pressed }) => [styles.actionCard, pressed && styles.actionCardPressed]}><MaterialIcons color={colors.primary} name={icon} size={27} /><Text style={styles.actionLabel}>{label}</Text></Pressable>; }
function Overview({ value, label }: { value: string; label: string }) { return <View style={styles.overviewCard}><Text style={styles.overviewValue}>{value}</Text><Text style={styles.overviewLabel}>{label}</Text></View>; }
export default function ProviderDashboardScreen() {
  const tabBarHeight = useBottomTabBarHeight();
  const { user } = useAuth(); const [summary, setSummary] = useState<Summary | null>(summaryCache?.value ?? null), [refreshing, setRefreshing] = useState(false), [error, setError] = useState(''); const refreshFlight = useRef(false);
  useEffect(() => { let live = true; loadSummary().then((next) => live && setSummary(next)).catch(() => live && setError('Unable to refresh dashboard.')).finally(() => live && setRefreshing(false)); return () => { live = false; }; }, []);
  const refresh = async () => { if (refreshFlight.current) return; refreshFlight.current = true; setRefreshing(true); setError(''); try { setSummary(await loadSummary(true)); } catch { setError('Unable to refresh dashboard.'); } finally { refreshFlight.current = false; setRefreshing(false); } };
  const name = user?.displayName?.trim().split(/\s+/)[0] || 'Provider';
  return <ScrollView contentContainerStyle={[styles.content, { paddingBottom: tabBarHeight + spacing.xl }]} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.primary} />}><View style={styles.hero}><View style={styles.heroAccent} /><Text style={styles.heroEyebrow}>PROVIDER WORKSPACE</Text><Text style={styles.heroTitle}>Welcome, {name}</Text><Text style={styles.heroCopy}>Manage your business presence and the work sent directly to you.</Text></View>{error ? <Text style={{ color: colors.error }}>{error}</Text> : null}<View style={styles.section}><Text style={styles.sectionTitle}>Profile setup</Text><Pressable accessibilityRole="button" onPress={() => router.push('/(provider)/profile')} style={({ pressed }) => [styles.card, pressed && styles.actionCardPressed]}><View style={styles.profileSetupRow}><View style={styles.iconTile}><MaterialIcons color={colors.primary} name="storefront" size={25} /></View><View style={styles.grow}><Text style={styles.cardTitle}>Manage your business profile</Text><Text style={styles.cardCopy}>Update your details, service areas, media and availability.</Text></View><MaterialIcons color={colors.primary} name="arrow-forward" size={22} /></View></Pressable></View><View style={styles.section}><Text style={styles.sectionTitle}>Quick actions</Text><View style={styles.actionGrid}><Action icon="add-business" label="Add Service" href="/(provider)/services" /><Action icon="design-services" label="Manage Services" href="/(provider)/services" /><Action icon="event-note" label="View Bookings" href={{ pathname: '/(provider)/jobs', params: { tab: 'bookings' } }} /><Action icon="inbox" label="View Requests" href={{ pathname: '/(provider)/jobs', params: { tab: 'requests' } }} /></View></View><View style={styles.section}><Text style={styles.sectionTitle}>Overview</Text><View style={styles.overviewGrid}><Overview value={summary ? String(summary.activeServices) : '—'} label="Active Services" /><Overview value={summary ? String(summary.pendingRequests) : '—'} label="Pending Requests" /><Overview value={!summary ? '—' : summary.hasAvailability ? 'Open' : 'Set hours'} label="Availability" /></View></View></ScrollView>;
}
