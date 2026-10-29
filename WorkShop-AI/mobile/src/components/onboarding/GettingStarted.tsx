import { DeviceEventEmitter, Pressable, Text } from 'react-native';
import { useAuth } from '@/src/context/AuthContext';
import type { ProviderProfile, Service } from '@/src/types/marketplace';
import { colors } from '@/src/theme';
export function ProviderGettingStarted({ provider }: { provider: ProviderProfile; activeTotal: number | null; services?: Service[] }) {
  const { user } = useAuth();
  if (!user || !user.roles.includes('provider') || user.roles.includes('admin') || provider.userId !== user.id) return null;
  return <Pressable accessibilityRole="button" accessibilityLabel="Take a quick provider tour" onPress={() => DeviceEventEmitter.emit('provider-tour:start')} style={{ minHeight: 44, justifyContent: 'center' }}><Text style={{ color: colors.primary, fontWeight: '600' }}>↗ Take a quick tour</Text></Pressable>;
}
