import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { router, useLocalSearchParams } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { requestDetailPlaceholderStyles as styles } from '@/src/styles';
import { colors, spacing } from '@/src/theme';

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default function RequestDetailRoute() {
  const tabBarHeight = useBottomTabBarHeight();
  const params = useLocalSearchParams<{
    created?: string | string[];
    requestId?: string | string[];
  }>();
  const requestId = firstValue(params.requestId);
  const created = firstValue(params.created) === '1';

  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <View
        style={[
          styles.container,
          { paddingBottom: tabBarHeight + spacing.lg },
        ]}>
        <Pressable
          accessibilityLabel="Go back"
          hitSlop={12}
          onPress={() => router.back()}
          style={styles.backButton}>
          <MaterialIcons color={colors.text} name="arrow-back" size={26} />
        </Pressable>

        <View style={styles.content}>
          <View style={styles.icon}>
            <MaterialIcons
              color={created ? colors.primary : colors.muted}
              name={created ? 'check-circle' : 'description'}
              size={42}
            />
          </View>
          <Text style={styles.eyebrow}>{created ? 'REQUEST CREATED' : 'SERVICE REQUEST'}</Text>
          <Text style={styles.title}>
            {created ? 'Your request was submitted' : 'Request details'}
          </Text>
          <Text style={styles.copy}>
            {created
              ? 'The provider can now review your request. Full request details and quote decisions will be added in the next workflow step.'
              : 'Full request details and quote decisions will be added in the next workflow step.'}
          </Text>
          {requestId ? (
            <View style={styles.idCard}>
              <Text style={styles.idLabel}>Request ID</Text>
              <Text selectable style={styles.idValue}>
                {requestId}
              </Text>
            </View>
          ) : (
            <Text style={styles.errorText}>The request ID is missing.</Text>
          )}
        </View>

        <Pressable
          accessibilityRole="button"
          onPress={() => router.replace('/requests')}
          style={styles.primaryButton}>
          <Text style={styles.primaryButtonText}>View my requests</Text>
          <MaterialIcons color={colors.white} name="arrow-forward" size={20} />
        </Pressable>
      </View>
    </SafeAreaView>
  );
}
