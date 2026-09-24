import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Pressable, Text, View } from 'react-native';

import { ProviderScreen } from '@/src/components/provider/ProviderScreen';
import { providerScreenStyles as styles } from '@/src/styles/provider/screens';
import { colors } from '@/src/theme';

export default function ProviderServicesScreen() {
  return (
    <ProviderScreen>
      <View>
        <Text style={styles.eyebrow}>PROVIDER WORKSPACE</Text>
        <Text style={styles.title}>My Services</Text>
        <Text style={styles.subtitle}>
          Manage the services customers can request from you.
        </Text>
      </View>

      <View style={styles.emptyCard}>
        <View style={styles.emptyIcon}>
          <MaterialIcons color={colors.primary} name="design-services" size={31} />
        </View>
        <Text style={styles.emptyTitle}>Service management</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: true }}
          disabled
          style={styles.disabledButton}>
          <Text style={styles.disabledButtonText}>Add Service</Text>
        </Pressable>
      </View>
    </ProviderScreen>
  );
}
