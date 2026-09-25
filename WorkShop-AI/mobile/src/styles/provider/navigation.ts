import { StyleSheet } from 'react-native';

import { colors, radius, spacing } from '@/src/theme';

export const providerNavigationStyles = StyleSheet.create({
  scene: {
    backgroundColor: colors.background,
  },
  item: {
    borderRadius: radius.md,
    marginVertical: spacing.xs,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 2,
  },
  bar: {
    position: 'absolute',
    right: spacing.md,
    left: spacing.md,
    minHeight: 64,
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.xs,
    borderTopWidth: 0,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    shadowColor: colors.text,
    shadowOffset: {
      width: 0,
      height: 10,
    },
    shadowOpacity: 0.12,
    shadowRadius: 22,
    elevation: 10,
  },
});
