import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import CustomerBookingsScreen from '@/src/screens/CustomerBookingsScreen';
import CustomerRequestsScreen from '@/src/screens/CustomerRequestsScreen';
import { customerActivityStyles as styles } from '@/src/styles';

interface CustomerActivityScreenProps {
  bottomContentInset?: number;
}

type ActivityTab = 'requests' | 'bookings';

function ActivityHeader({
  selected,
  onSelect,
}: {
  selected: ActivityTab;
  onSelect: (tab: ActivityTab) => void;
}) {
  return (
    <View style={styles.header}>
      <Text style={styles.eyebrow}>YOUR ACTIVITY</Text>
      <Text style={styles.title}>My Activity</Text>
      <Text style={styles.subtitle}>
        Track your service requests and confirmed bookings.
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
                {tab === 'requests' ? 'Requests' : 'Bookings'}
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
  const [selected, setSelected] = useState<ActivityTab>('requests');
  const header = <ActivityHeader selected={selected} onSelect={setSelected} />;

  return selected === 'requests' ? (
    <CustomerRequestsScreen bottomContentInset={bottomContentInset} header={header} />
  ) : (
    <CustomerBookingsScreen bottomContentInset={bottomContentInset} header={header} />
  );
}
