import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { colors, radius, spacing } from '@/src/theme';

interface Props extends TextInputProps { label: string; error?: string; password?: boolean }
export function AuthInput({ label, error, password, ...props }: Props) {
  const [visible, setVisible] = useState(false);
  return <View style={styles.group}>
    <Text style={styles.label}>{label}</Text>
    <View style={[styles.field, error ? styles.fieldError : undefined]}>
      <TextInput {...props} style={styles.input} placeholderTextColor="#929B97" secureTextEntry={password && !visible} accessibilityLabel={label} />
      {password && <Pressable onPress={() => setVisible((value) => !value)} hitSlop={10} accessibilityRole="button" accessibilityLabel={visible ? 'Hide password' : 'Show password'}>
        <MaterialIcons name={visible ? 'visibility-off' : 'visibility'} size={22} color={colors.muted} />
      </Pressable>}
    </View>
    {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
  </View>;
}
const styles = StyleSheet.create({
  group: { gap: spacing.xs }, label: { color: colors.text, fontSize: 14, fontWeight: '700' }, field: { minHeight: 56, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.surface, paddingHorizontal: spacing.md }, fieldError: { borderColor: colors.error }, input: { flex: 1, minHeight: 54, color: colors.text, fontSize: 16, paddingVertical: 0 }, error: { color: colors.error, fontSize: 13, lineHeight: 18 },
});
