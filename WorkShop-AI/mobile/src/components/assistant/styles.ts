import { StyleSheet } from 'react-native';
import { colors, radius, spacing } from '../../theme';

export const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  header: { padding: spacing.md, gap: spacing.xs, borderBottomWidth: 1, borderColor: colors.border },
  title: { fontSize: 26, fontWeight: '700', color: colors.text },
  heading: { fontSize: 16, fontWeight: '600', color: colors.text },
  text: { fontSize: 15, lineHeight: 23, color: colors.text, flexShrink: 1 },
  muted: { fontSize: 13, lineHeight: 20, color: colors.muted, flexShrink: 1 },
  content: { padding: spacing.md, gap: spacing.md },
  stack: { gap: spacing.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  card: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing.md, gap: spacing.sm },
  bubble: { backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.md, gap: spacing.sm },
  userBubble: { backgroundColor: colors.primarySoft, marginLeft: spacing.lg },
  button: { minHeight: 44, justifyContent: 'center', borderRadius: radius.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, backgroundColor: colors.primarySoft },
  buttonText: { color: colors.primary, fontWeight: '600', flexShrink: 1 },
  disabled: { opacity: 0.45 },
  notice: { padding: spacing.sm, backgroundColor: colors.errorSoft, color: colors.error, borderRadius: radius.sm },
  composer: { gap: spacing.xs, padding: spacing.sm, borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, padding: spacing.sm, color: colors.text, backgroundColor: colors.white, minHeight: 44 },
  messageInput: { minHeight: 48, maxHeight: 112, textAlignVertical: 'top' },
});
