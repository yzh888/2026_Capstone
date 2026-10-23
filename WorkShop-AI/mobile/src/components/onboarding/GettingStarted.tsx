import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '@/src/context/AuthContext';
import type { ProviderProfile, Service } from '@/src/types/marketplace';
import { colors, radius, spacing } from '@/src/theme';
import { onboardingKey, useDismissed } from './useDismissed';
import { profileProgress, serviceProgress, verificationCopy } from './progress';

function Action({ label, onPress }: { label: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.action, pressed && { opacity: 0.65 }]}><Text style={styles.actionText}>{label}</Text></Pressable>;
}
export function CustomerWelcome() {
  const { user } = useAuth();
  if (!user || user.roles.includes('provider') || user.roles.includes('admin')) return null;
  return <CustomerIntroduction key={user.id} userId={user.id} />;
}
function CustomerIntroduction({ userId }: { userId: string }) {
  const { ready, dismissed, dismiss } = useDismissed(onboardingKey(userId, 'customer'));
  if (!ready || dismissed) return null;
  return <View style={styles.card}><Text accessibilityRole="header" style={styles.title}>Find your first local service</Text><Text style={styles.copy}>Search for a service, compare providers and request a quote.</Text><View style={styles.actions}><Action label="Find services" onPress={() => router.push('/search')} /><Action label="Dismiss" onPress={dismiss} /></View></View>;
}
export function ProviderGettingStarted({ provider, activeTotal, services = [] }: { provider: ProviderProfile; activeTotal: number | null; services?: Service[] }) {
  const { user } = useAuth();
  if (!user || !user.roles.includes('provider') || user.roles.includes('admin') || provider.userId !== user.id) return null;
  return <ProviderIntroduction key={`${user.id}:${provider.id}`} userId={user.id} name={user.displayName} accountStatus={user.accountStatus} provider={provider} activeTotal={activeTotal} hasService={services.some(service => service.providerId === provider.id)} />;
}
function ProviderIntroduction(props: { provider: ProviderProfile; activeTotal: number | null; hasService: boolean; userId: string; name: string; accountStatus: string }) {
  const { ready, dismissed, dismiss } = useDismissed(onboardingKey(props.userId, 'provider'));
  return !ready || dismissed ? null : <ProviderSteps {...props} dismiss={dismiss} />;
}
function ProviderSteps({ provider, activeTotal, hasService, name, accountStatus, dismiss }: { provider: ProviderProfile; activeTotal: number | null; hasService: boolean; name: string; accountStatus: string; dismiss: () => void }) {
  const profile = profileProgress(provider, name), services = serviceProgress([hasService ? 1 : activeTotal, null, null, null], provider, accountStatus);
  const completed = profile === 'completed' && services === 'completed';
  return <View style={styles.card}><Text accessibilityRole="header" style={styles.title}>{completed ? 'Your business basics are ready' : 'Get started'}</Text>
    <Action label="Dismiss provider introduction" onPress={dismiss} />
    {completed ? <Text style={styles.copy}>Business profile and first service: Completed. Created services may still be drafts or unpublished.</Text> : <>
      <View style={styles.step}><Text style={styles.heading}>Complete your business profile</Text><Text style={styles.copy}>{profile === 'completed' ? 'Completed' : 'Check the required business name and account details.'}</Text><Action label={profile === 'completed' ? 'View profile' : 'Complete profile'} onPress={() => router.push('/(provider)/profile')} /></View>
      <View style={styles.step}><Text style={styles.heading}>Create your first service</Text><Text style={styles.copy}>{services === 'completed' ? 'Completed — a service has been created; it may be unpublished.' : services === 'incomplete' ? 'No services created yet.' : 'Service creation progress cannot be confirmed from this overview. You can still create or manage services.'}</Text><Action label={services === 'completed' ? 'Manage services' : 'Create a service'} onPress={() => router.push('/(provider)/services')} />{services === 'unknown' && <Action label="Manage services" onPress={() => router.push('/(provider)/services')} />}</View>
    </>}
    <Text style={styles.copy}>{verificationCopy(provider.verificationStatus)}</Text><Action label="View profile and certificates" onPress={() => router.push('/(provider)/profile')} />
    <Text style={styles.note}>Dismissal is saved only on this device/browser. Verification is separate from these business basics.</Text>
  </View>;
}
const styles = StyleSheet.create({
  card: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.md, gap: spacing.sm },
  title: { color: colors.text, fontSize: 20, fontWeight: '800' }, heading: { color: colors.text, fontSize: 16, fontWeight: '700' },
  copy: { color: colors.text, lineHeight: 22 }, note: { color: colors.muted, lineHeight: 20, fontSize: 12 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  action: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start', paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.sm, backgroundColor: colors.primarySoft },
  actionText: { color: colors.primary, fontWeight: '700' }, step: { borderTopWidth: 1, borderColor: colors.border, paddingTop: spacing.md, gap: spacing.sm },
});
