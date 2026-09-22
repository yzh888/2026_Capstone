import { createRequestStyles as styles } from '@/src/styles';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { router, useLocalSearchParams } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, spacing } from '@/src/theme';

export default function CreateRequestRoutePlaceholder() {
  const tabBarHeight = useBottomTabBarHeight();
  const { providerId, serviceId } = useLocalSearchParams<{
    providerId?: string;
    serviceId?: string;
  }>();
  const hasRequiredIds = Boolean(providerId && serviceId);

  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <View style={[styles.container, { paddingBottom: tabBarHeight + spacing.lg }]}>
        <Pressable accessibilityLabel="Back to provider details" hitSlop={12} onPress={() => router.back()}>
          <MaterialIcons color={colors.text} name="arrow-back" size={26} />
        </Pressable>
        <Text style={styles.eyebrow}>CUSTOMER REQUEST</Text>
        <Text style={styles.title}>Create service request</Text>
        <View style={styles.card}>
          <View style={styles.icon}>
            <MaterialIcons color={colors.primary} name="description" size={32} />
          </View>
          <Text style={styles.cardTitle}>{hasRequiredIds ? 'Service selected' : 'Selection unavailable'}</Text>
          <Text style={styles.copy}>
            {hasRequiredIds
              ? 'The provider and service are ready. The request form will be implemented in the next Customer workflow step.'
              : 'Return to provider details and select a service before creating a request.'}
          </Text>
        </View>
      </View>
    </SafeAreaView>
  );
}
