import { roleSelectionStyles as styles } from '@/src/styles';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router, type Href } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { AuthScreen } from '@/src/components/AuthScreen';
import { colors } from '@/src/theme';

function RoleCard({ icon, title, copy, role }: { icon: keyof typeof MaterialIcons.glyphMap; title: string; copy: string; role: 'customer' | 'provider' }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={`Register as ${title}`} onPress={() => router.push(`/(auth)/register?role=${role}` as Href)} style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}>
    <View style={styles.icon}><MaterialIcons name={icon} size={26} color={colors.primary} /></View><View style={styles.cardCopy}><Text style={styles.cardTitle}>{title}</Text><Text style={styles.copy}>{copy}</Text></View><MaterialIcons name="arrow-forward" size={22} color={colors.primary} />
  </Pressable>;
}
export default function RoleSelectionScreen() {
  return <AuthScreen compact><Pressable accessibilityRole="button" accessibilityLabel="Back to login" onPress={() => router.back()} style={styles.back}><MaterialIcons name="arrow-back" size={22} color={colors.text} /></Pressable>
    <Text style={styles.eyebrow}>CREATE YOUR ACCOUNT</Text><Text style={styles.title}>How will you use Workshop AI?</Text><Text style={styles.intro}>Choose the path that best fits you. You can finish the rest of your profile later.</Text>
    <View style={styles.cards}><RoleCard role="customer" icon="home-repair-service" title="Customer" copy="I need help from trusted local professionals." /><RoleCard role="provider" icon="handyman" title="Service Provider" copy="I offer professional services to local customers." /></View>
    <Pressable accessibilityRole="link" onPress={() => router.replace('/(auth)/login' as Href)}><Text style={styles.login}>Already registered? <Text style={styles.loginStrong}>Log in</Text></Text></Pressable>
  </AuthScreen>;
}
