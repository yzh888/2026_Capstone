import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import type { PropsWithChildren } from 'react';
import { ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { providerScreenStyles as styles } from '@/src/styles/provider/screens';
import { spacing } from '@/src/theme';

export function ProviderScreen({ children }: PropsWithChildren) {
  const tabBarHeight = useBottomTabBarHeight();

  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: tabBarHeight + spacing.xl },
        ]}
        showsVerticalScrollIndicator={false}>
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}
