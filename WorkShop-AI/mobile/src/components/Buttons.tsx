import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, Text } from 'react-native';

import { buttonStyles as styles } from '@/src/styles';
import { colors } from '@/src/theme';

interface PrimaryButtonProps {
  label: string;
  loading?: boolean;
  disabled?: boolean;
  onPress(): void;
}

export function PrimaryButton({ label, loading, disabled, onPress }: PrimaryButtonProps) {
  const inactive = disabled || loading;
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(inactive), busy: Boolean(loading) }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.primary,
        pressed && styles.pressed,
        inactive && styles.disabled,
      ]}>
      {loading ? (
        <ActivityIndicator color={colors.white} />
      ) : (
        <Text style={styles.primaryText}>{label}</Text>
      )}
    </Pressable>
  );
}

export function GoogleButton({ onPress }: { onPress(): void }) {
  const { t } = useTranslation();
  return (
    <Pressable
      accessibilityLabel={t('continueWithGoogle')}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.google, pressed && styles.googlePressed]}>
      <MaterialIcons color="#4285F4" name="g-mobiledata" size={31} />
      <Text style={styles.googleText}>{t('continueWithGoogle')}</Text>
    </Pressable>
  );
}
