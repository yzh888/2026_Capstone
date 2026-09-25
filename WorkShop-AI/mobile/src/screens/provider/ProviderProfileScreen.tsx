import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import type { ComponentProps } from 'react';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { PrimaryButton } from '@/src/components/Buttons';
import { ProviderScreen } from '@/src/components/provider/ProviderScreen';
import { useAuth } from '@/src/context/AuthContext';
import { providerScreenStyles as styles } from '@/src/styles/provider/screens';
import { colors } from '@/src/theme';

type MaterialIconName = ComponentProps<typeof MaterialIcons>['name'];

const PROFILE_SECTIONS: {
  icon: MaterialIconName;
  title: string;
  hint: string;
}[] = [
  { icon: 'storefront', title: 'Business Profile', hint: 'Business details and introduction' },
  { icon: 'location-on', title: 'Service Areas', hint: 'Locations your business serves' },
  { icon: 'verified-user', title: 'Credentials', hint: 'Licences and professional documents' },
  { icon: 'photo-library', title: 'Portfolio', hint: 'Examples of your work' },
  { icon: 'event-available', title: 'Availability', hint: 'Working hours and special dates' },
];

export default function ProviderProfileScreen() {
  const { logout } = useAuth();
  const [busy, setBusy] = useState(false);

  const signOut = async () => {
    setBusy(true);
    try {
      await logout();
    } finally {
      setBusy(false);
    }
  };

  return (
    <ProviderScreen>
      <View>
        <Text style={styles.eyebrow}>PROVIDER WORKSPACE</Text>
        <Text style={styles.title}>Profile</Text>
        <Text style={styles.subtitle}>
          Your professional presence and business settings will live here.
        </Text>
      </View>

      <View style={styles.profileRows}>
        {PROFILE_SECTIONS.map((section, index) => (
          <View
            key={section.title}
            style={[
              styles.profileRow,
              index === PROFILE_SECTIONS.length - 1 && styles.profileRowLast,
            ]}>
            <View style={styles.iconTile}>
              <MaterialIcons color={colors.primary} name={section.icon} size={23} />
            </View>
            <View style={styles.profileRowText}>
              <Text style={styles.profileRowTitle}>{section.title}</Text>
              <Text style={styles.profileRowHint}>{section.hint}</Text>
            </View>
            <MaterialIcons color={colors.muted} name="lock-clock" size={20} />
          </View>
        ))}
      </View>

      <View style={styles.logoutSection}>
        <PrimaryButton
          label={busy ? 'Logging out…' : 'Log out'}
          loading={busy}
          onPress={signOut}
        />
      </View>
    </ProviderScreen>
  );
}
