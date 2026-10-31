import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';

import ProviderBookingsScreen from '@/src/screens/provider/ProviderBookingsScreen';
import ProviderRequestsScreen from '@/src/screens/provider/ProviderRequestsScreen';
import { customerActivityStyles as styles } from '@/src/styles';
import { NotificationBell } from '@/src/screens/NotificationsScreen';

type JobsTab = 'requests' | 'bookings';

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function MyJobsHeader({
  selected,
  onSelect,
}: {
  selected: JobsTab;
  onSelect: (tab: JobsTab) => void;
}) {
  const { t } = useTranslation();
  return (
    <View style={styles.header}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}><View style={{ flex: 1 }}><Text style={styles.eyebrow}>{t('providerWorkspace.mobile.kicker')}</Text><Text style={styles.title}>{t('tabs.myJobs')}</Text></View><NotificationBell returnTo="provider-jobs" returnTab={selected} /></View>
      <Text style={styles.subtitle}>
        {t('providerWorkspace.myJobs.subtitle')}
      </Text>
      <View accessibilityRole="tablist" style={styles.segmentedControl}>
        {(['requests', 'bookings'] as const).map((tab) => {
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
                {tab === 'requests' ? t('nav.requests') : t('nav.bookings')}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export default function ProviderMyJobsScreen() {
  const params = useLocalSearchParams<{ tab?: string | string[] }>();
  const requestedTab = firstValue(params.tab);
  const [selected, setSelected] = useState<JobsTab>(
    requestedTab === 'bookings' ? 'bookings' : 'requests',
  );

  useEffect(() => {
    setSelected(requestedTab === 'bookings' ? 'bookings' : 'requests');
  }, [requestedTab]);

  const header = <MyJobsHeader selected={selected} onSelect={setSelected} />;

  return selected === 'requests' ? (
    <ProviderRequestsScreen header={header} />
  ) : (
    <ProviderBookingsScreen header={header} />
  );
}
