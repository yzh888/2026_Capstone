import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocalSearchParams } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import CustomerBookingsScreen from '@/src/screens/CustomerBookingsScreen';
import CustomerRequestsScreen from '@/src/screens/CustomerRequestsScreen';
import CustomerReferencesScreen from '@/src/screens/CustomerReferencesScreen';
import { formatLocale } from '@/src/i18n';
import { NotificationBell } from '@/src/screens/NotificationsScreen';
import { customerActivityStyles as styles } from '@/src/styles';

interface CustomerActivityScreenProps {
  bottomContentInset?: number;
}

type ActivityTab = 'requests' | 'bookings' | 'references';

function ActivityHeader({
  selected,
  onSelect,
}: {
  selected: ActivityTab;
  onSelect: (tab: ActivityTab) => void;
}) {
  const { t } = useTranslation();
  return (
    <View style={styles.header}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}><View style={{ flex: 1 }}><Text style={styles.eyebrow}>{t('activity.eyebrow').toLocaleUpperCase(formatLocale())}</Text><Text style={styles.title}>{t('activity.title')}</Text></View><NotificationBell returnTo="customer-activity" returnTab={selected} /></View>
      <Text style={styles.subtitle}>
        {t('activity.copy')}
      </Text>
      <View accessibilityLabel={t('activity.sections')} accessibilityRole="tablist" style={styles.segmentedControl}>
        {(['requests', 'bookings', 'references'] as const).map((tab) => {
          const active = selected === tab;
          return (
            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              key={tab}
              onPress={() => onSelect(tab)}
              style={({ pressed }) => [
                styles.segment,
                active && styles.segmentActive,
                pressed && styles.segmentPressed,
              ]}>
              <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                {t(`activity.${tab}`)}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export default function CustomerActivityScreen({
  bottomContentInset = 0,
}: CustomerActivityScreenProps) {
  const params = useLocalSearchParams<{ tab?: string | string[] }>();
  const requested = Array.isArray(params.tab) ? params.tab[0] : params.tab;
  const [selected, setSelected] = useState<ActivityTab>(requested === 'references' ? 'references' : requested === 'bookings' ? 'bookings' : 'requests');
  useEffect(() => { setSelected(requested === 'references' ? 'references' : requested === 'bookings' ? 'bookings' : 'requests'); }, [requested]);
  const header = <ActivityHeader selected={selected} onSelect={setSelected} />;

  return selected === 'requests' ? (
    <CustomerRequestsScreen bottomContentInset={bottomContentInset} header={header} />
  ) : selected === 'bookings' ? (
    <CustomerBookingsScreen bottomContentInset={bottomContentInset} header={header} />
  ) : (
    <CustomerReferencesScreen bottomContentInset={bottomContentInset} header={header} />
  );
}
