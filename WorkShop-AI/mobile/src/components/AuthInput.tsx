import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, TextInput, View, type TextInputProps } from 'react-native';

import { authInputStyles as styles } from '@/src/styles';
import { colors } from '@/src/theme';

interface Props extends TextInputProps {
  label: string;
  error?: string;
  password?: boolean;
}

export function AuthInput({ label, error, password, ...props }: Props) {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);
  return (
    <View style={styles.group}>
      <Text style={styles.label}>{label}</Text>
      <View style={[styles.field, error ? styles.fieldError : undefined]}>
        <TextInput
          {...props}
          accessibilityLabel={label}
          placeholderTextColor="#929B97"
          secureTextEntry={password && !visible}
          style={styles.input}
        />
        {password ? (
          <Pressable
            accessibilityLabel={visible ? t('mobileAuth.hidePassword') : t('mobileAuth.showPassword')}
            accessibilityRole="button"
            hitSlop={10}
            onPress={() => setVisible((value) => !value)}>
            <MaterialIcons
              color={colors.muted}
              name={visible ? 'visibility-off' : 'visibility'}
              size={22}
            />
          </Pressable>
        ) : null}
      </View>
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}
