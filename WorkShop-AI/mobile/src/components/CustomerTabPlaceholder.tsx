import { customerTabPlaceholderStyles as styles } from '@/src/styles';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { formatLocale } from '@/src/i18n';
import { colors, spacing } from '@/src/theme';

type MaterialIconName = React.ComponentProps<typeof MaterialIcons>['name'];

interface CustomerTabPlaceholderProps {
  description: string;
  icon: MaterialIconName;
  title: string;
}

export function CustomerTabPlaceholder({
  description,
  icon,
  title,
}: CustomerTabPlaceholderProps) {
  const { t } = useTranslation();
  const tabBarHeight = useBottomTabBarHeight();

  return (
    <SafeAreaView style={styles.safe}>
      <View
        style={[
          styles.container,
          { paddingBottom: tabBarHeight + spacing.lg },
        ]}>
        <Text style={styles.eyebrow}>{t('register.customer').toLocaleUpperCase(formatLocale())}</Text>
        <Text style={styles.title}>{title}</Text>
        <View style={styles.card}>
          <View style={styles.icon}>
            <MaterialIcons color={colors.primary} name={icon} size={32} />
          </View>
          <Text style={styles.cardTitle}>{title}</Text>
          <Text style={styles.copy}>{description}</Text>
        </View>
      </View>
    </SafeAreaView>
  );
}
