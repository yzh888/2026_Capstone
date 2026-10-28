import { StyleSheet } from 'react-native';
import { colors, radius, spacing } from '../../theme';

// The existing Provider profile and certificate card surfaces are the reference.
export const providerProfileFormStyles = StyleSheet.create({
  card: { gap: spacing.sm, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, padding: spacing.md, borderRadius: radius.md },
  input: { color: colors.text, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, padding: 11, backgroundColor: colors.background, marginTop: 4, minHeight: 48, fontSize: 16 },
});
