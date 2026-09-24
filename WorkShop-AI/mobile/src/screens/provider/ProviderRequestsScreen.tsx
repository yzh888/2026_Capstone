import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Text, View } from 'react-native';

import { ProviderScreen } from '@/src/components/provider/ProviderScreen';
import { providerScreenStyles as styles } from '@/src/styles/provider/screens';
import { colors } from '@/src/theme';

export default function ProviderRequestsScreen() {
  return (
    <ProviderScreen>
      <View>
        <Text style={styles.eyebrow}>PROVIDER WORKSPACE</Text>
        <Text style={styles.title}>Requests</Text>
        <Text style={styles.subtitle}>
          Keep track of service requests sent directly to your business.
        </Text>
      </View>

      <View style={styles.emptyCard}>
        <View style={styles.emptyIcon}>
          <MaterialIcons color={colors.primary} name="mark-email-unread" size={31} />
        </View>
        <Text style={styles.emptyTitle}>No requests to show</Text>
        <Text style={styles.emptyCopy}>
          Requests sent directly to your provider profile will appear here.
        </Text>
      </View>
    </ProviderScreen>
  );
}
