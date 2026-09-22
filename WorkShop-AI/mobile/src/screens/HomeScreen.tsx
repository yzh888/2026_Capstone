import { homeStyles as styles } from '@/src/styles';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BrandMark } from '@/src/components/BrandMark';
import { PrimaryButton } from '@/src/components/Buttons';
import { useAuth } from '@/src/context/AuthContext';
import { colors, spacing } from '@/src/theme';

interface HomeScreenProps {
  bottomContentInset?: number;
}

export default function HomeScreen({ bottomContentInset = 0 }: HomeScreenProps) {
  const { user, logout } = useAuth(); const [busy, setBusy] = useState(false);
  const isProvider = user?.roles.includes('provider');
  const signOut = async () => { setBusy(true); try { await logout(); } finally { setBusy(false); } };
  return <SafeAreaView style={styles.safe}><View style={[styles.container, { paddingBottom: spacing.lg + bottomContentInset }]}>
    <BrandMark />
    <View style={styles.card}><View style={styles.icon}><MaterialIcons name={isProvider ? 'handyman' : 'home-repair-service'} size={34} color={colors.primary} /></View><Text style={styles.eyebrow}>{isProvider ? 'PROVIDER HOME' : 'CUSTOMER HOME'}</Text><Text style={styles.title}>Welcome, {user?.displayName}</Text><Text style={styles.copy}>Your mobile workspace is ready. More Workshop AI tools will arrive in a later phase.</Text><View style={styles.role}><Text style={styles.roleLabel}>Current role</Text><Text style={styles.roleValue}>{isProvider ? 'Service Provider' : 'Customer'}</Text></View></View>
    <PrimaryButton label={busy ? 'Logging out…' : 'Log out'} loading={busy} onPress={signOut} />
  </View></SafeAreaView>;
}
