import { StyleSheet, type TextStyle } from 'react-native';
import type { CSSStyle } from 'react-native-reanimated';
import { colors, radius, spacing } from '@/src/theme';
export const sharedStyles = StyleSheet.create({
    screen: {
        flex: 1,
        backgroundColor: colors.background
    },
    flex: {
        flex: 1
    },
    authEyebrow: {
        color: colors.accent,
        fontSize: 12,
        fontWeight: '900',
        letterSpacing: 1.4
    },
    errorBanner: {
        color: colors.error,
        backgroundColor: colors.errorSoft,
        borderRadius: 10,
        padding: 12,
        fontSize: 13,
        lineHeight: 19
    },
    strongLink: {
        color: colors.primary,
        fontWeight: '800'
    },
    selectedControl: {
        borderColor: colors.primary,
        backgroundColor: colors.primarySoft
    },
    selectedControlText: {
        color: colors.primary
    },
    primaryPressed: {
        backgroundColor: colors.primaryPressed
    },
    primaryButtonText: {
        color: colors.white,
        fontSize: 16,
        fontWeight: '800'
    },
    softPressed: {
        backgroundColor: colors.primarySoft
    },
    pressOpacity: {
        opacity: 0.76
    },
    disabled: {
        opacity: 0.55
    }
});
export const rootLayoutStyles = StyleSheet.create({
    loading: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.background
    },
    stackContent: {
        backgroundColor: colors.background
    }
});
export const customerTabLayoutStyles = StyleSheet.create({
    scene: {
        backgroundColor: colors.background
    },
    item: {
        borderRadius: radius.md,
        marginVertical: spacing.xs
    },
    label: {
        fontSize: 12,
        fontWeight: '700',
        marginBottom: 2
    },
    bar: {
        position: 'absolute',
        right: spacing.md,
        left: spacing.md,
        paddingHorizontal: spacing.xs,
        paddingTop: spacing.xs,
        borderTopWidth: 0,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.lg,
        backgroundColor: colors.surface,
        shadowColor: colors.text,
        shadowOffset: {
            width: 0,
            height: 10
        },
        shadowOpacity: 0.12,
        shadowRadius: 22,
        elevation: 10
    }
});
// Reanimated CSS animation props are not part of React Native's StyleSheet types.
export const helloWaveStyles: { wave: CSSStyle<TextStyle> } = {
    wave: {
        fontSize: 28,
        lineHeight: 32,
        marginTop: -6,
        animationName: {
            '50%': {
                transform: [{
                    rotate: '25deg'
                }]
            }
        },
        animationIterationCount: 4,
        animationDuration: '300ms'
    }
};
const authScreenLocalStyles = StyleSheet.create({
    scroll: {
        flexGrow: 1,
        backgroundColor: colors.background
    },
    hero: {
        height: 245,
        overflow: 'hidden',
        backgroundColor: colors.primary,
        padding: spacing.lg
    },
    compactHero: {
        height: 180
    },
    art: {
        position: 'absolute',
        width: 210,
        height: 150,
        right: 18,
        bottom: 5
    },
    sun: {
        position: 'absolute',
        width: 48,
        height: 48,
        borderRadius: 24,
        right: 8,
        top: 8,
        backgroundColor: '#EFB56E'
    },
    house: {
        position: 'absolute',
        width: 124,
        height: 78,
        right: 22,
        bottom: 12,
        borderRadius: radius.sm,
        backgroundColor: colors.surface
    },
    roof: {
        position: 'absolute',
        width: 108,
        height: 58,
        left: 8,
        top: -30,
        backgroundColor: '#A8BBAA',
        transform: [{
            rotate: '45deg'
        }]
    },
    door: {
        position: 'absolute',
        width: 30,
        height: 46,
        left: 47,
        bottom: 0,
        borderTopLeftRadius: 7,
        borderTopRightRadius: 7,
        backgroundColor: colors.accent
    },
    person: {
        position: 'absolute',
        width: 46,
        height: 78,
        left: 13,
        bottom: 5,
        borderRadius: 24,
        backgroundColor: '#DFA17C'
    },
    sheet: {
        flex: 1,
        marginTop: -26,
        borderTopLeftRadius: radius.sheet,
        borderTopRightRadius: radius.sheet,
        backgroundColor: colors.background,
        paddingHorizontal: spacing.lg,
        paddingTop: spacing.xl,
        paddingBottom: spacing.xxl
    }
});
export const authScreenStyles = {
    safe: sharedStyles.screen,
    flex: sharedStyles.flex,
    ...authScreenLocalStyles
};
export const brandMarkStyles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10
    },
    mark: {
        width: 38,
        height: 38,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radius.sm,
        backgroundColor: colors.primary
    },
    lightMark: {
        backgroundColor: colors.surface
    },
    dot: {
        width: 7,
        height: 7,
        marginBottom: 3,
        borderRadius: 4,
        backgroundColor: colors.accent
    },
    bar: {
        width: 18,
        height: 6,
        borderRadius: 3,
        backgroundColor: colors.primarySoft
    },
    name: {
        color: colors.text,
        fontSize: 19,
        fontWeight: '800',
        letterSpacing: -0.4
    },
    lightText: {
        color: colors.white
    }
});
export const authInputStyles = StyleSheet.create({
    group: {
        gap: spacing.xs
    },
    label: {
        color: colors.text,
        fontSize: 14,
        fontWeight: '700'
    },
    field: {
        minHeight: 56,
        flexDirection: 'row',
        alignItems: 'center',
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md,
        backgroundColor: colors.surface,
        paddingHorizontal: spacing.md
    },
    fieldError: {
        borderColor: colors.error
    },
    input: {
        flex: 1,
        minHeight: 54,
        color: colors.text,
        fontSize: 16,
        paddingVertical: 0
    },
    error: {
        color: colors.error,
        fontSize: 13,
        lineHeight: 18
    }
});
const buttonLocalStyles = StyleSheet.create({
    primary: {
        minHeight: 56,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radius.md,
        backgroundColor: colors.primary,
        paddingHorizontal: spacing.lg
    },
    google: {
        minHeight: 54,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: spacing.sm,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md,
        backgroundColor: colors.surface,
        paddingHorizontal: spacing.md
    },
    googleText: {
        color: colors.text,
        fontSize: 15,
        fontWeight: '700'
    }
});
export const buttonStyles = {
    primary: buttonLocalStyles.primary,
    pressed: sharedStyles.primaryPressed,
    disabled: sharedStyles.disabled,
    primaryText: sharedStyles.primaryButtonText,
    google: buttonLocalStyles.google,
    googlePressed: sharedStyles.softPressed,
    googleText: buttonLocalStyles.googleText
};
export const loginStyles = {
    ...StyleSheet.create({
        heading: {
            gap: spacing.xs,
            marginBottom: spacing.lg
        },
        title: {
            color: colors.text,
            fontSize: 34,
            lineHeight: 40,
            fontWeight: '900',
            letterSpacing: -1.2
        },
        copy: {
            color: colors.muted,
            fontSize: 16,
            lineHeight: 24
        },
        form: {
            gap: spacing.md
        },
        divider: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.sm,
            marginVertical: 2
        },
        line: {
            flex: 1,
            height: 1,
            backgroundColor: colors.border
        },
        or: {
            color: colors.muted,
            fontSize: 10,
            fontWeight: '800',
            letterSpacing: 0.7
        },
        switchRow: {
            flexDirection: 'row',
            justifyContent: 'center',
            flexWrap: 'wrap',
            gap: spacing.xs,
            marginTop: spacing.lg
        },
        switchText: {
            color: colors.muted,
            fontSize: 14
        },
        link: {
            color: colors.primary,
            fontSize: 14,
            fontWeight: '800'
        }
    }),
    eyebrow: sharedStyles.authEyebrow,
    error: sharedStyles.errorBanner
};
export const registerStyles = {
    ...StyleSheet.create({
        back: {
            width: 44,
            height: 44,
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: spacing.md,
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: 22,
            backgroundColor: colors.surface
        },
        title: {
            color: colors.text,
            fontSize: 32,
            fontWeight: '900',
            letterSpacing: -1,
            marginTop: 4
        },
        copy: {
            color: colors.muted,
            fontSize: 15,
            lineHeight: 22,
            marginTop: spacing.xs
        },
        form: {
            gap: spacing.md,
            marginTop: spacing.lg
        },
        login: {
            color: colors.muted,
            textAlign: 'center',
            marginTop: spacing.lg
        }
    }),
    eyebrow: sharedStyles.authEyebrow,
    error: sharedStyles.errorBanner,
    loginStrong: sharedStyles.strongLink
};
export const roleSelectionStyles = {
    ...StyleSheet.create({
        back: {
            width: 44,
            height: 44,
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: spacing.lg,
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: 22,
            backgroundColor: colors.surface
        },
        title: {
            maxWidth: 330,
            color: colors.text,
            fontSize: 31,
            lineHeight: 37,
            fontWeight: '900',
            letterSpacing: -1,
            marginTop: spacing.xs
        },
        intro: {
            color: colors.muted,
            fontSize: 15,
            lineHeight: 23,
            marginTop: spacing.sm
        },
        cards: {
            gap: spacing.md,
            marginTop: spacing.xl
        },
        card: {
            minHeight: 118,
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.md,
            padding: spacing.md,
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: radius.lg,
            backgroundColor: colors.surface
        },
        icon: {
            width: 50,
            height: 50,
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: 16,
            backgroundColor: colors.primarySoft
        },
        cardCopy: {
            flex: 1,
            gap: 4
        },
        cardTitle: {
            color: colors.text,
            fontSize: 18,
            fontWeight: '800'
        },
        copy: {
            color: colors.muted,
            fontSize: 14,
            lineHeight: 20
        },
        login: {
            color: colors.muted,
            textAlign: 'center',
            marginTop: spacing.xl
        }
    }),
    eyebrow: sharedStyles.authEyebrow,
    cardPressed: sharedStyles.selectedControl,
    loginStrong: sharedStyles.strongLink
};
export const modalStyles = StyleSheet.create({
    container: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20
    },
    link: {
        marginTop: 15,
        paddingVertical: 15
    }
});
export const parallaxStyles = StyleSheet.create({
    container: {
        flex: 1
    },
    header: {
        height: 250,
        overflow: 'hidden'
    },
    content: {
        flex: 1,
        padding: 32,
        gap: 16,
        overflow: 'hidden'
    }
});
export const themedTextStyles = StyleSheet.create({
    default: {
        fontSize: 16,
        lineHeight: 24
    },
    defaultSemiBold: {
        fontSize: 16,
        lineHeight: 24,
        fontWeight: '600'
    },
    title: {
        fontSize: 32,
        fontWeight: 'bold',
        lineHeight: 32
    },
    subtitle: {
        fontSize: 20,
        fontWeight: 'bold'
    },
    link: {
        lineHeight: 30,
        fontSize: 16,
        color: '#0a7ea4'
    }
});
export const collapsibleStyles = StyleSheet.create({
    heading: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6
    },
    content: {
        marginTop: 6,
        marginLeft: 24
    }
});
export const customerTabPlaceholderStyles = StyleSheet.create({
    safe: {
        flex: 1,
        backgroundColor: colors.background
    },
    container: {
        flex: 1,
        padding: spacing.lg
    },
    eyebrow: {
        color: colors.primary,
        fontSize: 12,
        fontWeight: '800',
        letterSpacing: 1.3
    },
    title: {
        marginTop: spacing.xs,
        color: colors.text,
        fontSize: 34,
        fontWeight: '900',
        letterSpacing: -1
    },
    card: {
        alignItems: 'center',
        marginTop: spacing.xl,
        padding: spacing.xl,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.lg,
        backgroundColor: colors.surface,
        shadowColor: colors.text,
        shadowOffset: {
            width: 0,
            height: 8
        },
        shadowOpacity: 0.06,
        shadowRadius: 18,
        elevation: 3
    },
    icon: {
        width: 68,
        height: 68,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radius.lg,
        backgroundColor: colors.primarySoft
    },
    cardTitle: {
        marginTop: spacing.lg,
        color: colors.text,
        fontSize: 22,
        fontWeight: '800'
    },
    copy: {
        marginTop: spacing.sm,
        color: colors.muted,
        fontSize: 15,
        lineHeight: 23,
        textAlign: 'center'
    }
});
export const locationAutocompleteStyles = StyleSheet.create({
    inputRow: {
        minHeight: 54,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md,
        backgroundColor: colors.surface,
        paddingHorizontal: spacing.md
    },
    input: {
        flex: 1,
        color: colors.text,
        fontSize: 15,
        paddingVertical: spacing.md
    },
    error: {
        color: colors.error,
        fontSize: 13,
        marginTop: spacing.xs
    },
    note: {
        color: colors.muted,
        fontSize: 13,
        marginTop: spacing.xs
    },
    suggestions: {
        overflow: 'hidden',
        borderWidth: 1,
        borderTopWidth: 0,
        borderColor: colors.border,
        borderBottomLeftRadius: radius.md,
        borderBottomRightRadius: radius.md,
        backgroundColor: colors.surface
    },
    suggestion: {
        minHeight: 54,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm,
        borderTopWidth: 1,
        borderTopColor: colors.border
    },
    suggestionPressed: {
        backgroundColor: colors.primarySoft
    },
    suggestionCopy: {
        flex: 1
    },
    suggestionTitle: {
        color: colors.text,
        fontSize: 14,
        fontWeight: '700'
    },
    suggestionSubtitle: {
        color: colors.muted,
        fontSize: 12,
        marginTop: 2
    },
    attribution: {
        color: colors.muted,
        fontSize: 10,
        padding: spacing.sm,
        textAlign: 'center'
    }
});
export const searchFiltersModalStyles = StyleSheet.create({
    safe: {
        flex: 1,
        backgroundColor: colors.background
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.md
    },
    eyebrow: {
        color: colors.accent,
        fontSize: 10,
        fontWeight: '900',
        letterSpacing: 1.1
    },
    title: {
        color: colors.text,
        fontSize: 27,
        fontWeight: '900',
        marginTop: 2
    },
    content: {
        padding: spacing.md,
        paddingBottom: spacing.xxl
    },
    sectionTitle: {
        color: colors.text,
        fontSize: 16,
        fontWeight: '900',
        marginTop: spacing.lg,
        marginBottom: spacing.sm
    },
    chipRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: spacing.sm
    },
    chip: {
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.pill,
        backgroundColor: colors.surface,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm
    },
    chipSelected: {
        borderColor: colors.primary,
        backgroundColor: colors.primarySoft
    },
    chipDisabled: {
        opacity: 0.45
    },
    chipText: {
        color: colors.muted,
        fontSize: 13,
        fontWeight: '700'
    },
    chipTextSelected: {
        color: colors.primary
    },
    radiusRow: {
        marginTop: spacing.sm
    },
    twoColumns: {
        flexDirection: 'row',
        gap: spacing.sm
    },
    field: {
        flex: 1
    },
    fieldLabel: {
        color: colors.muted,
        fontSize: 12,
        fontWeight: '700',
        marginBottom: spacing.xs
    },
    input: {
        minHeight: 50,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md,
        backgroundColor: colors.surface,
        color: colors.text,
        fontSize: 15,
        paddingHorizontal: spacing.md
    },
    disabledRow: {
        opacity: 0.55
    },
    switchRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing.md,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md,
        backgroundColor: colors.surface,
        padding: spacing.md,
        marginTop: spacing.lg
    },
    switchCopy: {
        flex: 1
    },
    switchTitle: {
        color: colors.text,
        fontSize: 15,
        fontWeight: '800'
    },
    switchDescription: {
        color: colors.muted,
        fontSize: 12,
        marginTop: 3
    },
    error: {
        color: colors.error,
        fontSize: 13,
        marginTop: spacing.md
    },
    footer: {
        flexDirection: 'row',
        gap: spacing.sm,
        borderTopWidth: 1,
        borderTopColor: colors.border,
        backgroundColor: colors.surface,
        padding: spacing.md
    },
    secondaryButton: {
        minHeight: 52,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: colors.primary,
        borderRadius: radius.md,
        paddingHorizontal: spacing.lg
    },
    secondaryButtonText: {
        color: colors.primary,
        fontSize: 15,
        fontWeight: '800'
    },
    primaryButton: {
        minHeight: 52,
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radius.md,
        backgroundColor: colors.primary,
        paddingHorizontal: spacing.lg
    },
    primaryButtonText: {
        color: colors.white,
        fontSize: 15,
        fontWeight: '800'
    }
});
export const searchResultCardStyles = StyleSheet.create({
    card: {
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.lg,
        backgroundColor: colors.surface,
        padding: spacing.md,
        marginBottom: spacing.md
    },
    cardPressed: {
        opacity: 0.76
    },
    topRow: {
        flexDirection: 'row',
        gap: spacing.md
    },
    mark: {
        width: 58,
        height: 58,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radius.md,
        backgroundColor: colors.primarySoft
    },
    markText: {
        color: colors.primary,
        fontSize: 16,
        fontWeight: '900'
    },
    heading: {
        flex: 1
    },
    category: {
        color: colors.accent,
        fontSize: 11,
        fontWeight: '900',
        letterSpacing: 0.8
    },
    title: {
        color: colors.text,
        fontSize: 19,
        lineHeight: 24,
        fontWeight: '900',
        marginTop: 2
    },
    business: {
        color: colors.muted,
        fontSize: 14,
        fontWeight: '600',
        marginTop: 3
    },
    badges: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: spacing.xs,
        marginTop: spacing.md
    },
    aiBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        borderRadius: radius.pill,
        backgroundColor: colors.accentSoft,
        paddingHorizontal: spacing.sm,
        paddingVertical: spacing.xs
    },
    aiBadgeText: {
        color: colors.accent,
        fontSize: 12,
        fontWeight: '800'
    },
    verifiedBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        borderRadius: radius.pill,
        backgroundColor: colors.primarySoft,
        paddingHorizontal: spacing.sm,
        paddingVertical: spacing.xs
    },
    verifiedText: {
        color: colors.primary,
        fontSize: 12,
        fontWeight: '800'
    },
    meta: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: spacing.md,
        marginTop: spacing.md
    },
    metaItem: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4
    },
    metaText: {
        color: colors.muted,
        fontSize: 13,
        fontWeight: '700'
    },
    description: {
        color: colors.text,
        fontSize: 14,
        lineHeight: 21,
        marginTop: spacing.md
    },
    reasons: {
        borderRadius: radius.md,
        backgroundColor: colors.accentSoft,
        padding: spacing.md,
        marginTop: spacing.md
    },
    reasonsTitle: {
        color: colors.accent,
        fontSize: 13,
        fontWeight: '900',
        marginBottom: 4
    },
    reason: {
        color: colors.text,
        fontSize: 12,
        lineHeight: 18
    },
    footer: {
        flexDirection: 'row',
        alignItems: 'flex-end',
        justifyContent: 'space-between',
        gap: spacing.md,
        borderTopWidth: 1,
        borderTopColor: colors.border,
        marginTop: spacing.md,
        paddingTop: spacing.md
    },
    priceLabel: {
        color: colors.muted,
        fontSize: 11,
        fontWeight: '700'
    },
    price: {
        color: colors.text,
        fontSize: 18,
        fontWeight: '900',
        marginTop: 2
    },
    detailsAction: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4
    },
    detailsNote: {
        color: colors.primary,
        fontSize: 12,
        fontWeight: '800'
    },
    compareAction: {
        minHeight: 42,
        marginTop: spacing.md,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: spacing.xs,
        borderWidth: 1,
        borderColor: colors.primary,
        borderRadius: radius.md,
        paddingHorizontal: spacing.md
    },
    compareActionSelected: {
        backgroundColor: colors.primary
    },
    compareActionDisabled: {
        opacity: 0.45
    },
    compareActionText: {
        color: colors.primary,
        fontSize: 13,
        fontWeight: '800'
    },
    compareActionTextSelected: {
        color: colors.white
    }
});
export const customerSearchResultsStyles = StyleSheet.create({
    safe: {
        flex: 1,
        backgroundColor: colors.background
    },
    listContent: {
        paddingHorizontal: spacing.md,
        paddingTop: spacing.md
    },
    searchRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm
    },
    searchInputRow: {
        minHeight: 52,
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.pill,
        backgroundColor: colors.surface,
        paddingHorizontal: spacing.md
    },
    searchInput: {
        flex: 1,
        color: colors.text,
        fontSize: 15,
        paddingVertical: spacing.sm
    },
    searchSubmit: {
        minHeight: 46,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: spacing.xs,
        paddingHorizontal: spacing.md,
        borderRadius: radius.md,
        backgroundColor: colors.primary
    },
    searchSubmitText: {
        color: colors.white,
        fontSize: 13,
        fontWeight: '700'
    },
    summaryRow: {
        flexDirection: 'row',
        alignItems: 'flex-end',
        justifyContent: 'space-between',
        gap: spacing.md,
        marginTop: spacing.xl
    },
    summaryCopy: {
        flex: 1
    },
    eyebrow: {
        color: colors.accent,
        fontSize: 10,
        fontWeight: '900',
        letterSpacing: 1.1
    },
    title: {
        color: colors.text,
        fontSize: 25,
        lineHeight: 31,
        fontWeight: '900',
        marginTop: 3
    },
    location: {
        color: colors.muted,
        fontSize: 13,
        marginTop: 4
    },
    total: {
        color: colors.primary,
        fontSize: 13,
        fontWeight: '800'
    },
    controlsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginTop: spacing.lg
    },
    comparisonRow: {
        minHeight: 46,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing.sm,
        marginTop: spacing.sm
    },
    comparisonCount: {
        color: colors.muted,
        fontSize: 12,
        fontWeight: '700'
    },
    comparisonButton: {
        minHeight: 40,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.xs,
        borderRadius: radius.md,
        backgroundColor: colors.primary,
        paddingHorizontal: spacing.md
    },
    comparisonButtonText: {
        color: colors.white,
        fontSize: 12,
        fontWeight: '800'
    },
    comparisonMessage: {
        color: colors.error,
        fontSize: 12,
        fontWeight: '700',
        marginTop: spacing.xs
    },
    filterButton: {
        minHeight: 44,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.xs,
        borderWidth: 1,
        borderColor: colors.primary,
        borderRadius: radius.pill,
        paddingHorizontal: spacing.md
    },
    filterButtonText: {
        color: colors.primary,
        fontSize: 13,
        fontWeight: '800'
    },
    aiStatus: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        borderRadius: radius.pill,
        backgroundColor: colors.accentSoft,
        paddingHorizontal: spacing.sm,
        paddingVertical: spacing.xs
    },
    aiStatusText: {
        color: colors.accent,
        fontSize: 12,
        fontWeight: '800'
    },
    sortScroller: {
        marginHorizontal: -spacing.md,
        marginTop: spacing.md,
        marginBottom: spacing.md
    },
    sortRow: {
        flexDirection: 'row',
        gap: spacing.sm,
        paddingHorizontal: spacing.md
    },
    sortChip: {
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.pill,
        backgroundColor: colors.surface,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm
    },
    sortChipSelected: {
        borderColor: colors.primary,
        backgroundColor: colors.primarySoft
    },
    sortChipDisabled: {
        opacity: 0.4
    },
    sortChipText: {
        color: colors.muted,
        fontSize: 12,
        fontWeight: '700'
    },
    sortChipTextSelected: {
        color: colors.primary
    },
    clarification: {
        borderWidth: 1,
        borderColor: colors.accent,
        borderRadius: radius.lg,
        backgroundColor: colors.accentSoft,
        padding: spacing.md,
        marginBottom: spacing.md
    },
    clarificationTitleRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: spacing.sm
    },
    clarificationTitle: {
        flex: 1,
        color: colors.text,
        fontSize: 17,
        lineHeight: 22,
        fontWeight: '900'
    },
    clarificationMessage: {
        color: colors.muted,
        fontSize: 13,
        lineHeight: 19,
        marginTop: spacing.sm
    },
    suggestionList: {
        gap: spacing.xs,
        marginTop: spacing.md
    },
    suggestionButton: {
        borderRadius: radius.md,
        backgroundColor: colors.surface,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm
    },
    suggestionText: {
        color: colors.primary,
        fontSize: 13,
        fontWeight: '800'
    },
    stateCard: {
        alignItems: 'center',
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.lg,
        backgroundColor: colors.surface,
        padding: spacing.xl,
        marginTop: spacing.md
    },
    stateTitle: {
        color: colors.text,
        fontSize: 19,
        fontWeight: '900',
        textAlign: 'center',
        marginTop: spacing.md
    },
    stateCopy: {
        color: colors.muted,
        fontSize: 14,
        lineHeight: 20,
        textAlign: 'center',
        marginTop: spacing.xs
    },
    retryButton: {
        borderRadius: radius.md,
        backgroundColor: colors.primary,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.sm,
        marginTop: spacing.md
    },
    retryText: {
        color: colors.white,
        fontSize: 14,
        fontWeight: '800'
    },
    pagination: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing.sm,
        marginTop: spacing.sm
    },
    pageButton: {
        borderWidth: 1,
        borderColor: colors.primary,
        borderRadius: radius.md,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm
    },
    pageButtonDisabled: {
        opacity: 0.4
    },
    pageButtonText: {
        color: colors.primary,
        fontSize: 13,
        fontWeight: '800'
    },
    pageLabel: {
        color: colors.muted,
        fontSize: 12,
        fontWeight: '700'
    }
});
export const customerSearchStyles = StyleSheet.create({
    safe: {
        flex: 1,
        backgroundColor: colors.background
    },
    content: {
        paddingHorizontal: spacing.md,
        paddingTop: spacing.md
    },
    header: {
        marginBottom: spacing.lg
    },
    eyebrow: {
        color: colors.accent,
        fontSize: 11,
        fontWeight: '900',
        letterSpacing: 1.2
    },
    title: {
        color: colors.text,
        fontSize: 31,
        lineHeight: 37,
        fontWeight: '900',
        marginTop: spacing.xs
    },
    subtitle: {
        color: colors.muted,
        fontSize: 15,
        lineHeight: 22,
        marginTop: spacing.sm
    },
    searchCard: {
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.lg,
        backgroundColor: colors.surface,
        padding: spacing.md
    },
    label: {
        color: colors.text,
        fontSize: 13,
        fontWeight: '800',
        marginBottom: spacing.xs
    },
    queryRow: {
        minHeight: 64,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md,
        backgroundColor: colors.white,
        paddingHorizontal: spacing.md
    },
    queryRowError: {
        borderColor: colors.error
    },
    queryInput: {
        flex: 1,
        maxHeight: 100,
        color: colors.text,
        fontSize: 16,
        lineHeight: 22,
        paddingVertical: spacing.md
    },
    error: {
        color: colors.error,
        fontSize: 13,
        marginTop: spacing.xs
    },
    locationLabel: {
        marginTop: spacing.md
    },
    radiusSection: {
        marginTop: spacing.md
    },
    chipRow: {
        flexDirection: 'row',
        gap: spacing.sm
    },
    chip: {
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.pill,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm
    },
    chipSelected: {
        borderColor: colors.primary,
        backgroundColor: colors.primarySoft
    },
    chipText: {
        color: colors.muted,
        fontSize: 13,
        fontWeight: '700'
    },
    chipTextSelected: {
        color: colors.primary
    },
    searchButton: {
        minHeight: 56,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: spacing.sm,
        borderRadius: radius.md,
        backgroundColor: colors.primary,
        marginTop: spacing.lg
    },
    searchButtonPressed: {
        backgroundColor: colors.primaryPressed
    },
    searchButtonText: {
        color: colors.white,
        fontSize: 16,
        fontWeight: '800'
    },
    sectionHeading: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-end',
        marginTop: spacing.xl,
        marginBottom: spacing.md
    },
    sectionTitle: {
        color: colors.text,
        fontSize: 22,
        fontWeight: '900',
        marginTop: 3
    },
    link: {
        color: colors.primary,
        fontSize: 14,
        fontWeight: '800'
    },
    muted: {
        color: colors.muted,
        fontSize: 14
    },
    categoryGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: spacing.sm
    },
    categoryCard: {
        width: '48%',
        minHeight: 132,
        alignItems: 'center',
        justifyContent: 'center',
        gap: spacing.sm,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md,
        backgroundColor: colors.surface,
        padding: spacing.md
    },
    // categoryCard: { width: '48%', minHeight: 132, justifyContent: 'space-between', borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.surface, padding: spacing.md },
    categoryIcon: {
        width: 43,
        height: 43,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radius.sm,
        backgroundColor: colors.primarySoft
    },
    categoryMark: {
        color: colors.primary,
        fontSize: 13,
        fontWeight: '900'
    },
    categoryName: {
        color: colors.text,
        fontSize: 15,
        fontWeight: '800',
        textAlign: 'center',
        marginVertical: spacing.sm
    },
    cardPressed: {
        backgroundColor: colors.primarySoft
    },
    promptList: {
        gap: spacing.sm
    },
    prompt: {
        minHeight: 54,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing.md,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md,
        backgroundColor: colors.surface,
        paddingHorizontal: spacing.md
    },
    promptText: {
        flex: 1,
        color: colors.text,
        fontSize: 14,
        fontWeight: '700'
    }
});
export const homeStyles = StyleSheet.create({
    safe: {
        flex: 1,
        backgroundColor: colors.background
    },
    content: {
        paddingTop: spacing.md,
        paddingHorizontal: spacing.md
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing.md
    },
    headerIcon: {
        width: 54,
        height: 54,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radius.md,
        backgroundColor: colors.primarySoft
    },
    eyebrow: {
        color: colors.accent,
        fontSize: 12,
        fontWeight: '900',
        letterSpacing: 1.3
    },
    greeting: {
        color: colors.text,
        fontSize: 30,
        lineHeight: 36,
        fontWeight: '900',
        marginTop: spacing.xs
    },
    subtitle: {
        color: colors.muted,
        fontSize: 15,
        lineHeight: 21,
        marginTop: 2
    },
    searchShortcut: {
        minHeight: 58,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        marginTop: spacing.lg,
        paddingHorizontal: spacing.md,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md,
        backgroundColor: colors.surface,
        shadowColor: '#26312F',
        shadowOpacity: 0.06,
        shadowRadius: 12,
        shadowOffset: {
            width: 0,
            height: 5
        },
        elevation: 2
    },
    searchShortcutText: {
        flex: 1,
        color: colors.text,
        fontSize: 16,
        fontWeight: '700'
    },
    pressed: {
        opacity: 0.72
    },
    section: {
        marginTop: spacing.xl
    },
    sectionHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: spacing.md
    },
    sectionTitle: {
        color: colors.text,
        fontSize: 21,
        lineHeight: 27,
        fontWeight: '900'
    },
    loadingRow: {
        minHeight: 112,
        alignItems: 'center',
        justifyContent: 'center'
    },
    sectionMessage: {
        minHeight: 74,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        padding: spacing.md,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md,
        backgroundColor: colors.surface
    },
    sectionMessageText: {
        flex: 1,
        color: colors.muted,
        fontSize: 14,
        lineHeight: 20
    },
    retryText: {
        color: colors.primary,
        fontSize: 14,
        fontWeight: '900'
    },
    horizontalContent: {
        gap: spacing.md,
        paddingRight: spacing.md
    },
    categoryCard: {
        width: 112,
        minHeight: 112,
        alignItems: 'center',
        justifyContent: 'center',
        padding: spacing.sm,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md,
        backgroundColor: colors.surface
    },
    categoryIcon: {
        width: 48,
        height: 48,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radius.md,
        backgroundColor: colors.primarySoft
    },
    categoryName: {
        minHeight: 36,
        color: colors.text,
        fontSize: 14,
        lineHeight: 18,
        fontWeight: '800',
        textAlign: 'center',
        marginTop: spacing.sm
    },
    providerCard: {
        width: 244,
        padding: spacing.md,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.lg,
        backgroundColor: colors.surface
    },
    providerVisual: {
        height: 112,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: spacing.md,
        borderRadius: radius.md,
        backgroundColor: colors.primarySoft
    },
    providerInitials: {
        color: colors.primary,
        fontSize: 32,
        fontWeight: '900',
        letterSpacing: 1
    },
    cardTitle: {
        color: colors.text,
        fontSize: 17,
        lineHeight: 22,
        fontWeight: '900'
    },
    cardMeta: {
        color: colors.muted,
        fontSize: 13,
        lineHeight: 18,
        marginTop: spacing.xs
    },
    cardFooter: {
        minHeight: 26,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing.sm,
        marginTop: spacing.sm
    },
    ratingRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 3
    },
    ratingText: {
        color: colors.text,
        fontSize: 14,
        fontWeight: '800'
    },
    verifiedBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 3,
        paddingHorizontal: spacing.xs,
        paddingVertical: 4,
        borderRadius: radius.pill,
        backgroundColor: colors.primarySoft
    },
    verifiedText: {
        color: colors.primary,
        fontSize: 11,
        fontWeight: '800'
    },
    priceText: {
        color: colors.primary,
        fontSize: 14,
        fontWeight: '900',
        marginTop: spacing.sm
    },
    serviceCard: {
        width: 232,
        padding: spacing.md,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.lg,
        backgroundColor: colors.surface
    },
    serviceVisual: {
        minHeight: 92,
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        marginBottom: spacing.md,
        padding: spacing.md,
        borderRadius: radius.md,
        backgroundColor: colors.accentSoft
    },
    serviceCategory: {
        color: colors.muted,
        fontSize: 12,
        fontWeight: '800'
    },
    serviceFooter: {
        flexDirection: 'row',
        alignItems: 'flex-end',
        justifyContent: 'space-between',
        marginTop: 'auto'
    }
});
export const customerProfileStyles = StyleSheet.create({
    safe: {
        flex: 1,
        backgroundColor: colors.background
    },
    content: {
        paddingTop: spacing.md,
        paddingHorizontal: spacing.md
    },
    header: {
        alignItems: 'center',
        marginTop: spacing.xl
    },
    avatar: {
        width: 92,
        height: 92,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 46,
        backgroundColor: colors.primary
    },
    avatarText: {
        color: colors.white,
        fontSize: 30,
        fontWeight: '900'
    },
    name: {
        color: colors.text,
        fontSize: 27,
        lineHeight: 34,
        fontWeight: '900',
        textAlign: 'center',
        marginTop: spacing.md
    },
    email: {
        color: colors.muted,
        fontSize: 15,
        textAlign: 'center',
        marginTop: spacing.xs
    },
    statusBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.xs,
        marginTop: spacing.sm,
        paddingHorizontal: spacing.sm,
        paddingVertical: spacing.xs,
        borderRadius: radius.pill,
        backgroundColor: colors.primarySoft
    },
    statusDot: {
        width: 7,
        height: 7,
        borderRadius: 4,
        backgroundColor: colors.primary
    },
    statusText: {
        color: colors.primary,
        fontSize: 12,
        fontWeight: '900'
    },
    section: {
        marginTop: spacing.xl
    },
    sectionTitle: {
        color: colors.text,
        fontSize: 20,
        lineHeight: 26,
        fontWeight: '900',
        marginBottom: spacing.md
    },
    detailsCard: {
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.lg,
        backgroundColor: colors.surface
    },
    detailRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
        minHeight: 76,
        paddingHorizontal: spacing.md,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: colors.border
    },
    detailIcon: {
        width: 40,
        height: 40,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radius.sm,
        backgroundColor: colors.primarySoft
    },
    detailCopy: {
        flex: 1,
        paddingVertical: spacing.sm
    },
    detailLabel: {
        color: colors.muted,
        fontSize: 12,
        fontWeight: '800',
        letterSpacing: 0.6
    },
    detailValue: {
        color: colors.text,
        fontSize: 15,
        lineHeight: 21,
        fontWeight: '700',
        marginTop: 4
    },
    logoutSection: {
        marginTop: spacing.xl
    }
});
export const providerServiceDetailStyles = StyleSheet.create({
    safe: {
        flex: 1,
        backgroundColor: colors.background
    },
    hero: {
        height: 154,
        overflow: 'hidden',
        backgroundColor: colors.primarySoft
    },
    heroPatternOne: {
        position: 'absolute',
        width: 170,
        height: 170,
        borderRadius: 85,
        top: -75,
        right: -25,
        backgroundColor: colors.accentSoft
    },
    heroPatternTwo: {
        position: 'absolute',
        width: 150,
        height: 150,
        borderRadius: 34,
        bottom: -100,
        left: 58,
        backgroundColor: colors.surface,
        transform: [{
            rotate: '28deg'
        }]
    },
    backButton: {
        position: 'absolute',
        top: spacing.md,
        left: spacing.md,
        width: 46,
        height: 46,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 23,
        backgroundColor: colors.surface,
        shadowColor: colors.text,
        shadowOffset: {
            width: 0,
            height: 4
        },
        shadowOpacity: 0.12,
        shadowRadius: 8,
        elevation: 5
    },
    profileSection: {
        alignItems: 'center',
        paddingHorizontal: spacing.md,
        paddingBottom: spacing.lg
    },
    avatarShell: {
        width: 100,
        height: 100,
        alignItems: 'center',
        justifyContent: 'center',
        marginTop: -50,
        borderWidth: 5,
        borderColor: colors.background,
        borderRadius: 50,
        backgroundColor: colors.primary,
        overflow: 'hidden'
    },
    avatarImage: {
        width: '100%',
        height: '100%'
    },
    avatarText: {
        color: colors.white,
        fontSize: 30,
        fontWeight: '900'
    },
    providerName: {
        marginTop: spacing.sm,
        color: colors.text,
        fontSize: 29,
        lineHeight: 35,
        fontWeight: '900',
        textAlign: 'center',
        letterSpacing: -0.7
    },
    providerMeta: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'center',
        gap: spacing.md,
        marginTop: spacing.sm
    },
    metaItem: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4
    },
    metaText: {
        color: colors.text,
        fontSize: 13,
        fontWeight: '700'
    },
    verifiedText: {
        color: colors.primary,
        fontSize: 13,
        fontWeight: '800'
    },
    locationRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        justifyContent: 'center',
        gap: 4,
        marginTop: spacing.sm,
        paddingHorizontal: spacing.lg
    },
    locationText: {
        flexShrink: 1,
        color: colors.muted,
        fontSize: 13,
        lineHeight: 19,
        textAlign: 'center'
    },
    statsRow: {
        width: '100%',
        flexDirection: 'row',
        gap: spacing.sm,
        marginTop: spacing.lg
    },
    statCard: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: 78,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md,
        backgroundColor: colors.surface,
        padding: spacing.sm
    },
    statValue: {
        color: colors.text,
        fontSize: 21,
        fontWeight: '900'
    },
    statLabel: {
        color: colors.muted,
        fontSize: 10,
        lineHeight: 14,
        fontWeight: '700',
        textAlign: 'center',
        marginTop: 3
    },
    section: {
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.lg,
        borderTopWidth: 1,
        borderTopColor: colors.border
    },
    sectionHeading: {
        flexDirection: 'row',
        alignItems: 'flex-end',
        justifyContent: 'space-between',
        marginBottom: spacing.md
    },
    sectionTitle: {
        color: colors.text,
        fontSize: 23,
        fontWeight: '900',
        letterSpacing: -0.4
    },
    sectionDetail: {
        color: colors.muted,
        fontSize: 12,
        marginTop: 3
    },
    bodyCopy: {
        color: colors.text,
        fontSize: 15,
        lineHeight: 23
    },
    partialWarning: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: spacing.sm,
        marginHorizontal: spacing.md,
        marginBottom: spacing.md,
        borderRadius: radius.md,
        backgroundColor: colors.accentSoft,
        padding: spacing.md
    },
    partialWarningText: {
        flex: 1,
        color: colors.text,
        fontSize: 12,
        lineHeight: 18
    },
    emptySection: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        borderRadius: radius.md,
        backgroundColor: colors.surface,
        padding: spacing.md
    },
    emptyText: {
        flex: 1,
        color: colors.muted,
        fontSize: 13,
        lineHeight: 19
    },
    serviceList: {
        gap: spacing.sm
    },
    serviceCard: {
        minHeight: 98,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md,
        backgroundColor: colors.surface,
        padding: spacing.md
    },
    serviceCardSelected: {
        borderWidth: 2,
        borderColor: colors.primary,
        backgroundColor: colors.primarySoft
    },
    serviceMark: {
        width: 58,
        height: 58,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radius.md,
        backgroundColor: colors.primarySoft
    },
    serviceMarkSelected: {
        backgroundColor: colors.primary
    },
    serviceMarkText: {
        color: colors.primary,
        fontSize: 17,
        fontWeight: '900'
    },
    serviceMarkTextSelected: {
        color: colors.white
    },
    serviceCardBody: {
        flex: 1
    },
    serviceCategory: {
        color: colors.accent,
        fontSize: 10,
        fontWeight: '900',
        letterSpacing: 0.8
    },
    serviceName: {
        color: colors.text,
        fontSize: 16,
        lineHeight: 21,
        fontWeight: '800',
        marginTop: 2
    },
    servicePrice: {
        color: colors.primary,
        fontSize: 14,
        fontWeight: '900',
        marginTop: 5
    },
    pressed: {
        opacity: 0.76
    },
    detailCard: {
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.lg,
        backgroundColor: colors.surface,
        padding: spacing.md
    },
    detailTopRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: spacing.md,
        marginBottom: spacing.md
    },
    detailHeading: {
        flex: 1
    },
    detailCategory: {
        color: colors.accent,
        fontSize: 11,
        fontWeight: '900',
        letterSpacing: 0.8
    },
    detailTitle: {
        color: colors.text,
        fontSize: 21,
        lineHeight: 27,
        fontWeight: '900',
        marginTop: 3
    },
    detailPrice: {
        color: colors.primary,
        fontSize: 18,
        fontWeight: '900'
    },
    skillList: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: spacing.xs,
        marginTop: spacing.md
    },
    skillChip: {
        borderRadius: radius.pill,
        backgroundColor: colors.primarySoft,
        paddingHorizontal: spacing.sm,
        paddingVertical: spacing.xs
    },
    skillText: {
        color: colors.primary,
        fontSize: 12,
        fontWeight: '800'
    },
    inlineInfo: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: spacing.sm,
        borderTopWidth: 1,
        borderTopColor: colors.border,
        marginTop: spacing.md,
        paddingTop: spacing.md
    },
    inlineInfoText: {
        flex: 1,
        color: colors.muted,
        fontSize: 12,
        lineHeight: 18
    },
    horizontalBleed: {
        marginHorizontal: -spacing.md
    },
    portfolioRow: {
        flexDirection: 'row',
        gap: spacing.sm,
        paddingHorizontal: spacing.md
    },
    portfolioCard: {
        width: 210,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md,
        backgroundColor: colors.surface
    },
    portfolioImage: {
        width: '100%',
        height: 138,
        backgroundColor: colors.primarySoft
    },
    portfolioCaption: {
        color: colors.text,
        fontSize: 12,
        lineHeight: 17,
        padding: spacing.sm
    },
    listCard: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
        paddingVertical: spacing.sm
    },
    listIcon: {
        width: 42,
        height: 42,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 21,
        backgroundColor: colors.primarySoft
    },
    listBody: {
        flex: 1
    },
    listTitle: {
        color: colors.text,
        fontSize: 14,
        fontWeight: '800',
        textTransform: 'capitalize'
    },
    listCopy: {
        color: colors.muted,
        fontSize: 12,
        marginTop: 2
    },
    credentialVerified: {
        color: colors.primary,
        fontSize: 11,
        fontWeight: '900',
        textTransform: 'capitalize'
    },
    credentialStatus: {
        color: colors.muted,
        fontSize: 11,
        fontWeight: '800',
        textTransform: 'capitalize'
    },
    reviewCard: {
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md,
        backgroundColor: colors.surface,
        padding: spacing.md,
        marginBottom: spacing.sm
    },
    reviewTopRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing.sm
    },
    stars: {
        flexDirection: 'row'
    },
    reviewDate: {
        color: colors.muted,
        fontSize: 11
    },
    reviewText: {
        color: colors.text,
        fontSize: 14,
        lineHeight: 21,
        marginTop: spacing.sm
    },
    ctaBar: {
        position: 'absolute',
        left: 0,
        right: 0,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
        borderTopWidth: 1,
        borderTopColor: colors.border,
        backgroundColor: colors.surface,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm,
        shadowColor: colors.text,
        shadowOffset: {
            width: 0,
            height: -6
        },
        shadowOpacity: 0.1,
        shadowRadius: 12,
        elevation: 12
    },
    ctaSummary: {
        flex: 1
    },
    ctaLabel: {
        color: colors.muted,
        fontSize: 10,
        fontWeight: '700'
    },
    ctaService: {
        color: colors.text,
        fontSize: 13,
        fontWeight: '900',
        marginTop: 2
    },
    ctaButton: {
        minHeight: 48,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: spacing.xs,
        borderRadius: radius.md,
        backgroundColor: colors.primary,
        paddingHorizontal: spacing.md
    },
    ctaButtonPressed: {
        backgroundColor: colors.primaryPressed
    },
    ctaButtonDisabled: {
        opacity: 0.45
    },
    ctaButtonText: {
        color: colors.white,
        fontSize: 14,
        fontWeight: '900'
    },
    centerState: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        padding: spacing.xl
    },
    stateTitle: {
        color: colors.text,
        fontSize: 20,
        fontWeight: '900',
        textAlign: 'center',
        marginTop: spacing.md
    },
    stateCopy: {
        color: colors.muted,
        fontSize: 14,
        lineHeight: 21,
        textAlign: 'center',
        marginTop: spacing.sm
    },
    retryButton: {
        borderRadius: radius.md,
        backgroundColor: colors.primary,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.sm,
        marginTop: spacing.lg
    },
    retryText: {
        color: colors.white,
        fontSize: 14,
        fontWeight: '800'
    },
    errorHeader: {
        paddingHorizontal: spacing.md,
        paddingTop: spacing.sm
    }
});
export const createRequestSheetStyles = StyleSheet.create({
    overlay: {
        flex: 1,
        justifyContent: 'flex-end',
        backgroundColor: 'rgba(22, 30, 28, 0.42)'
    },
    backdrop: {
        ...StyleSheet.absoluteFillObject
    },
    keyboardView: {
        flex: 1,
        justifyContent: 'flex-end'
    },
    sheet: {
        maxHeight: '94%',
        overflow: 'hidden',
        borderTopLeftRadius: radius.sheet,
        borderTopRightRadius: radius.sheet,
        backgroundColor: colors.background
    },
    handle: {
        width: 44,
        height: 5,
        alignSelf: 'center',
        borderRadius: radius.pill,
        backgroundColor: colors.border,
        marginTop: spacing.sm
    },
    header: {
        minHeight: 76,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        paddingHorizontal: spacing.md,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
        backgroundColor: colors.surface
    },
    headerAction: {
        width: 42,
        height: 42,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radius.pill,
        backgroundColor: colors.background
    },
    headerCopy: {
        flex: 1,
        alignItems: 'center'
    },
    eyebrow: {
        color: colors.accent,
        fontSize: 10,
        fontWeight: '900',
        letterSpacing: 1
    },
    title: {
        color: colors.text,
        fontSize: 19,
        fontWeight: '900',
        marginTop: 2
    },
    resetButton: {
        minWidth: 50,
        alignItems: 'center',
        paddingVertical: spacing.sm
    },
    resetText: {
        color: colors.primary,
        fontSize: 13,
        fontWeight: '900'
    },
    content: {
        padding: spacing.md,
        paddingBottom: spacing.xl
    },
    summaryCard: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        padding: spacing.md,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.lg,
        backgroundColor: colors.surface
    },
    summaryIcon: {
        width: 48,
        height: 48,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radius.md,
        backgroundColor: colors.primarySoft
    },
    summaryCopy: {
        flex: 1
    },
    summaryCategory: {
        color: colors.accent,
        fontSize: 10,
        fontWeight: '900',
        letterSpacing: 0.8
    },
    summaryService: {
        color: colors.text,
        fontSize: 15,
        lineHeight: 20,
        fontWeight: '900',
        marginTop: 2
    },
    summaryProvider: {
        color: colors.muted,
        fontSize: 12,
        marginTop: 3
    },
    summaryPriceBox: {
        alignItems: 'flex-end'
    },
    summaryPriceLabel: {
        color: colors.muted,
        fontSize: 10,
        fontWeight: '700'
    },
    summaryPrice: {
        color: colors.primary,
        fontSize: 14,
        fontWeight: '900',
        marginTop: 3
    },
    section: {
        marginTop: spacing.lg
    },
    sectionTitle: {
        color: colors.text,
        fontSize: 17,
        lineHeight: 22,
        fontWeight: '900',
        marginBottom: spacing.sm
    },
    sectionHint: {
        color: colors.muted,
        fontSize: 12,
        marginTop: -spacing.xs,
        marginBottom: spacing.sm
    },
    fieldLabel: {
        color: colors.text,
        fontSize: 13,
        fontWeight: '800',
        marginBottom: spacing.xs
    },
    input: {
        minHeight: 50,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md,
        backgroundColor: colors.surface,
        color: colors.text,
        fontSize: 15,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm
    },
    inputError: {
        borderColor: colors.error
    },
    multilineInput: {
        minHeight: 116
    },
    fieldError: {
        color: colors.error,
        fontSize: 12,
        lineHeight: 17,
        marginTop: spacing.xs
    },
    characterCount: {
        color: colors.muted,
        fontSize: 11,
        textAlign: 'right',
        marginTop: spacing.xs
    },
    twoColumns: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: spacing.sm,
        marginTop: spacing.sm
    },
    column: {
        flex: 1
    },
    chipWrap: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: spacing.sm
    },
    choiceChip: {
        minHeight: 42,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.xs,
        maxWidth: '100%',
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.pill,
        backgroundColor: colors.surface
    },
    choiceChipSelected: {
        borderColor: colors.primary,
        backgroundColor: colors.primary
    },
    choiceChipText: {
        color: colors.text,
        fontSize: 13,
        fontWeight: '800'
    },
    choiceChipTextSelected: {
        color: colors.white
    },
    inlineState: {
        minHeight: 58,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        padding: spacing.md,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md,
        backgroundColor: colors.surface
    },
    inlineStateText: {
        flex: 1,
        color: colors.muted,
        fontSize: 13
    },
    inlineRetry: {
        color: colors.primary,
        fontSize: 13,
        fontWeight: '900'
    },
    footer: {
        paddingTop: spacing.md,
        paddingHorizontal: spacing.md,
        borderTopWidth: 1,
        borderTopColor: colors.border,
        backgroundColor: colors.surface
    },
    submitButton: {
        minHeight: 54,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: spacing.sm,
        borderRadius: radius.md,
        backgroundColor: colors.primary
    },
    submitButtonDisabled: {
        opacity: 0.5
    },
    submitButtonPressed: {
        backgroundColor: colors.primaryPressed
    },
    submitButtonText: {
        color: colors.white,
        fontSize: 16,
        fontWeight: '900'
    },
        locationOptions: {
        gap: spacing.xs,
        marginTop: spacing.xs,
    },
});
export const customerRequestsStyles = StyleSheet.create({
    safe: {
        flex: 1,
        backgroundColor: colors.background
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing.md,
        paddingTop: spacing.md,
        paddingHorizontal: spacing.md
    },
    eyebrow: {
        color: colors.accent,
        fontSize: 11,
        fontWeight: '900',
        letterSpacing: 1.1
    },
    title: {
        color: colors.text,
        fontSize: 30,
        lineHeight: 37,
        fontWeight: '900',
        marginTop: 2
    },
    subtitle: {
        color: colors.muted,
        fontSize: 13,
        lineHeight: 19,
        marginTop: spacing.xs
    },
    findButton: {
        width: 48,
        height: 48,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radius.pill,
        backgroundColor: colors.primarySoft
    },
    filterScroll: {
        flexGrow: 0,
        marginTop: spacing.lg,
        borderBottomWidth: 1,
        borderBottomColor: colors.border
    },
    filterContent: {
        gap: spacing.sm,
        paddingHorizontal: spacing.md,
        paddingBottom: spacing.md
    },
    filterChip: {
        minHeight: 39,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: spacing.md,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.pill,
        backgroundColor: colors.surface
    },
    filterChipSelected: {
        borderColor: colors.primary,
        backgroundColor: colors.primary
    },
    filterChipText: {
        color: colors.text,
        fontSize: 13,
        fontWeight: '800'
    },
    filterChipTextSelected: {
        color: colors.white
    },
    listContent: {
        flexGrow: 1,
        gap: spacing.md,
        padding: spacing.md
    },
    card: {
        padding: spacing.md,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.lg,
        backgroundColor: colors.surface,
        shadowColor: '#26312F',
        shadowOpacity: 0.06,
        shadowRadius: 12,
        shadowOffset: {
            width: 0,
            height: 5
        },
        elevation: 2
    },
    cardPressed: {
        opacity: 0.74
    },
    cardTopRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: spacing.sm
    },
    cardHeading: {
        flex: 1
    },
    statusColumn: {
        alignItems: 'flex-end',
        gap: spacing.xs
    },
    cardCategory: {
        color: colors.accent,
        fontSize: 11,
        fontWeight: '900',
        letterSpacing: 0.8
    },
    cardTitle: {
        color: colors.text,
        fontSize: 18,
        lineHeight: 24,
        fontWeight: '900',
        marginTop: spacing.xs
    },
    statusBadge: {
        paddingHorizontal: spacing.sm,
        paddingVertical: spacing.xs,
        borderRadius: radius.pill
    },
    statusOpen: {
        backgroundColor: colors.primarySoft
    },
    statusMatched: {
        backgroundColor: '#E5ECF4'
    },
    statusQuoted: {
        backgroundColor: colors.accentSoft
    },
    statusBooked: {
        backgroundColor: '#E2EEE8'
    },
    statusDraft: {
        backgroundColor: '#ECEBE7'
    },
    statusClosed: {
        backgroundColor: colors.errorSoft
    },
    statusText: {
        color: colors.text,
        fontSize: 11,
        fontWeight: '900'
    },
    cardFacts: {
        gap: spacing.sm,
        marginTop: spacing.md,
        paddingTop: spacing.md,
        borderTopWidth: 1,
        borderTopColor: colors.border
    },
    factRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: spacing.sm
    },
    factCopy: {
        flex: 1
    },
    factLabel: {
        color: colors.muted,
        fontSize: 10,
        fontWeight: '800',
        letterSpacing: 0.5
    },
    factValue: {
        color: colors.text,
        fontSize: 13,
        lineHeight: 18,
        fontWeight: '700',
        marginTop: 2
    },
    cardFooter: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing.sm,
        marginTop: spacing.md,
        paddingTop: spacing.md,
        borderTopWidth: 1,
        borderTopColor: colors.border
    },
    createdText: {
        color: colors.muted,
        fontSize: 11
    },
    viewAction: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.xs
    },
    viewActionText: {
        color: colors.primary,
        fontSize: 12,
        fontWeight: '900'
    },
    centerState: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        padding: spacing.xl
    },
    emptyState: {
        flex: 1,
        minHeight: 360,
        alignItems: 'center',
        justifyContent: 'center',
        padding: spacing.xl
    },
    emptyIcon: {
        width: 72,
        height: 72,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radius.lg,
        backgroundColor: colors.primarySoft
    },
    stateTitle: {
        color: colors.text,
        fontSize: 20,
        fontWeight: '900',
        textAlign: 'center',
        marginTop: spacing.md
    },
    stateCopy: {
        color: colors.muted,
        fontSize: 14,
        lineHeight: 21,
        textAlign: 'center',
        marginTop: spacing.sm
    },
    retryButton: {
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.sm,
        borderRadius: radius.md,
        backgroundColor: colors.primary,
        marginTop: spacing.lg
    },
    retryButtonText: {
        color: colors.white,
        fontSize: 14,
        fontWeight: '900'
    },
    emptyButton: {
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.md,
        borderRadius: radius.md,
        backgroundColor: colors.primary,
        marginTop: spacing.lg
    },
    emptyButtonText: {
        color: colors.white,
        fontSize: 14,
        fontWeight: '900'
    },
    footerLoader: {
        marginVertical: spacing.lg
    }
});
export const customerActivityStyles = StyleSheet.create({
    header: {
        paddingTop: spacing.md,
        paddingHorizontal: spacing.md
    },
    eyebrow: {
        color: colors.accent,
        fontSize: 11,
        fontWeight: '900',
        letterSpacing: 1.1
    },
    title: {
        color: colors.text,
        fontSize: 30,
        lineHeight: 37,
        fontWeight: '900',
        marginTop: 2
    },
    subtitle: {
        color: colors.muted,
        fontSize: 13,
        lineHeight: 19,
        marginTop: spacing.xs
    },
    segmentedControl: {
        flexDirection: 'row',
        padding: 4,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md,
        backgroundColor: colors.surface,
        marginTop: spacing.lg
    },
    segment: {
        minHeight: 42,
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radius.sm
    },
    segmentActive: {
        backgroundColor: colors.primary
    },
    segmentPressed: {
        opacity: 0.76
    },
    segmentText: {
        color: colors.text,
        fontSize: 14,
        fontWeight: '800'
    },
    segmentTextActive: {
        color: colors.white
    }
});
export const customerBookingsStyles = StyleSheet.create({
    safe: {
        flex: 1,
        backgroundColor: colors.background
    },
    header: {
        paddingTop: spacing.md,
        paddingHorizontal: spacing.md
    },
    eyebrow: {
        color: colors.accent,
        fontSize: 11,
        fontWeight: '900',
        letterSpacing: 1.1
    },
    title: {
        color: colors.text,
        fontSize: 30,
        lineHeight: 37,
        fontWeight: '900',
        marginTop: 2
    },
    subtitle: {
        color: colors.muted,
        fontSize: 13,
        lineHeight: 19,
        marginTop: spacing.xs
    },
    filterScroll: {
        flexGrow: 0,
        marginTop: spacing.lg,
        borderBottomWidth: 1,
        borderBottomColor: colors.border
    },
    filterContent: {
        gap: spacing.sm,
        paddingHorizontal: spacing.md,
        paddingBottom: spacing.md
    },
    filterChip: {
        minHeight: 39,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: spacing.md,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.pill,
        backgroundColor: colors.surface
    },
    filterChipSelected: {
        borderColor: colors.primary,
        backgroundColor: colors.primary
    },
    filterChipText: {
        color: colors.text,
        fontSize: 13,
        fontWeight: '800'
    },
    filterChipTextSelected: {
        color: colors.white
    },
    listContent: {
        flexGrow: 1,
        gap: spacing.md,
        padding: spacing.md
    },
    card: {
        flexDirection: 'row',
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.lg,
        backgroundColor: colors.surface,
        shadowColor: '#26312F',
        shadowOpacity: 0.06,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 5 },
        elevation: 2
    },
    cardPressed: {
        opacity: 0.74
    },
    imageFrame: {
        width: 104,
        minHeight: 190,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.primarySoft
    },
    image: {
        width: '100%',
        height: '100%'
    },
    cardBody: {
        flex: 1,
        padding: spacing.md
    },
    cardTopRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: spacing.sm
    },
    cardHeading: {
        flex: 1
    },
    providerName: {
        color: colors.text,
        fontSize: 16,
        lineHeight: 21,
        fontWeight: '900'
    },
    summary: {
        color: colors.muted,
        fontSize: 12,
        lineHeight: 18,
        marginTop: 2
    },
    statusBadge: {
        maxWidth: 105,
        paddingHorizontal: spacing.sm,
        paddingVertical: spacing.xs,
        borderRadius: radius.pill
    },
    statusPending: {
        backgroundColor: colors.accentSoft
    },
    statusConfirmed: {
        backgroundColor: colors.primarySoft
    },
    statusInProgress: {
        backgroundColor: '#E5ECF4'
    },
    statusCompleted: {
        backgroundColor: '#ECEBE7'
    },
    statusCancelled: {
        backgroundColor: colors.errorSoft
    },
    statusText: {
        color: colors.text,
        fontSize: 10,
        lineHeight: 14,
        fontWeight: '900',
        textAlign: 'center'
    },
    facts: {
        gap: spacing.sm,
        marginTop: spacing.md,
        paddingTop: spacing.md,
        borderTopWidth: 1,
        borderTopColor: colors.border
    },
    factRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm
    },
    factText: {
        flex: 1,
        color: colors.text,
        fontSize: 12,
        lineHeight: 18,
        fontWeight: '700'
    },
    cardFooter: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing.sm,
        marginTop: spacing.md,
        paddingTop: spacing.md,
        borderTopWidth: 1,
        borderTopColor: colors.border
    },
    reference: {
        flex: 1,
        color: colors.muted,
        fontSize: 10
    },
    viewAction: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.xs
    },
    viewActionText: {
        color: colors.primary,
        fontSize: 11,
        fontWeight: '900'
    },
    centerState: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        padding: spacing.xl
    },
    emptyState: {
        flex: 1,
        minHeight: 360,
        alignItems: 'center',
        justifyContent: 'center',
        padding: spacing.xl
    },
    emptyIcon: {
        width: 72,
        height: 72,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radius.lg,
        backgroundColor: colors.primarySoft
    },
    stateTitle: {
        color: colors.text,
        fontSize: 20,
        fontWeight: '900',
        textAlign: 'center',
        marginTop: spacing.md
    },
    stateCopy: {
        color: colors.muted,
        fontSize: 14,
        lineHeight: 21,
        textAlign: 'center',
        marginTop: spacing.sm
    },
    retryButton: {
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.sm,
        borderRadius: radius.md,
        backgroundColor: colors.primary,
        marginTop: spacing.lg
    },
    retryButtonText: {
        color: colors.white,
        fontSize: 14,
        fontWeight: '900'
    },
    footerLoader: {
        marginVertical: spacing.lg
    },
    inlineError: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        padding: spacing.md,
        borderWidth: 1,
        borderColor: colors.error,
        borderRadius: radius.md,
        backgroundColor: colors.errorSoft
    },
    inlineErrorText: {
        flex: 1,
        color: colors.error,
        fontSize: 12,
        lineHeight: 18,
        fontWeight: '700'
    },
    inlineRetryButton: {
        paddingHorizontal: spacing.sm,
        paddingVertical: spacing.xs,
        borderRadius: radius.sm,
        backgroundColor: colors.surface
    },
    inlineRetryText: {
        color: colors.error,
        fontSize: 12,
        fontWeight: '900'
    }
});
export const customerBookingDetailStyles = StyleSheet.create({
    safe: {
        flex: 1,
        backgroundColor: colors.background
    },
    header: {
        minHeight: 68,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: spacing.md,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
        backgroundColor: colors.surface
    },
    backButton: {
        width: 46,
        height: 46,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radius.pill,
        backgroundColor: colors.background
    },
    pressed: {
        opacity: 0.7
    },
    headerTitle: {
        color: colors.text,
        fontSize: 18,
        fontWeight: '900'
    },
    headerCopy: {
        flex: 1,
        alignItems: 'center'
    },
    headerReference: {
        color: colors.muted,
        fontSize: 10,
        fontWeight: '700',
        marginTop: 2
    },
    headerSpacer: {
        width: 46
    },
    content: {
        padding: spacing.md
    },
    centerState: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        padding: spacing.xl
    },
    stateTitle: {
        color: colors.text,
        fontSize: 21,
        fontWeight: '900',
        textAlign: 'center',
        marginTop: spacing.md
    },
    stateCopy: {
        color: colors.muted,
        fontSize: 14,
        lineHeight: 21,
        textAlign: 'center',
        marginTop: spacing.sm
    },
    primaryButton: {
        minHeight: 46,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: spacing.lg,
        borderRadius: radius.md,
        backgroundColor: colors.primary,
        marginTop: spacing.lg
    },
    primaryButtonText: {
        color: colors.white,
        fontSize: 14,
        fontWeight: '900'
    },
    successBanner: {
        padding: spacing.md,
        borderRadius: radius.md,
        color: colors.primary,
        backgroundColor: colors.primarySoft,
        fontSize: 13,
        lineHeight: 19,
        fontWeight: '700',
        marginBottom: spacing.md
    },
    errorBanner: {
        padding: spacing.md,
        borderRadius: radius.md,
        color: colors.error,
        backgroundColor: colors.errorSoft,
        fontSize: 13,
        lineHeight: 19,
        fontWeight: '700'
    },
    summaryCard: {
        padding: spacing.lg,
        borderRadius: radius.lg,
        backgroundColor: colors.primarySoft
    },
    summaryTopRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: spacing.sm
    },
    eyebrow: {
        flex: 1,
        color: colors.accent,
        fontSize: 11,
        fontWeight: '900',
        letterSpacing: 1
    },
    statusBadge: {
        maxWidth: 170,
        paddingHorizontal: spacing.sm,
        paddingVertical: spacing.xs,
        borderRadius: radius.pill
    },
    statusPending: {
        backgroundColor: colors.accentSoft
    },
    statusConfirmed: {
        backgroundColor: '#CFE6D8'
    },
    statusInProgress: {
        backgroundColor: '#E5ECF4'
    },
    statusCompleted: {
        backgroundColor: '#ECEBE7'
    },
    statusCancelled: {
        backgroundColor: colors.errorSoft
    },
    statusText: {
        color: colors.text,
        fontSize: 10,
        lineHeight: 14,
        fontWeight: '900',
        textAlign: 'center'
    },
    bookingTitle: {
        color: colors.text,
        fontSize: 25,
        lineHeight: 32,
        fontWeight: '900',
        marginTop: spacing.md
    },
    providerName: {
        color: colors.muted,
        fontSize: 14,
        fontWeight: '700',
        marginTop: spacing.xs
    },
    pendingBanner: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        padding: spacing.md,
        borderWidth: 1,
        borderColor: colors.accent,
        borderRadius: radius.md,
        backgroundColor: colors.accentSoft,
        marginTop: spacing.md
    },
    pendingText: {
        flex: 1,
        color: colors.text,
        fontSize: 12,
        lineHeight: 18,
        fontWeight: '700'
    },
    section: {
        marginTop: spacing.lg
    },
    sectionTitle: {
        color: colors.text,
        fontSize: 19,
        lineHeight: 25,
        fontWeight: '900'
    },
    card: {
        gap: spacing.md,
        padding: spacing.md,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.lg,
        backgroundColor: colors.surface,
        marginTop: spacing.sm
    },
    infoRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: spacing.sm
    },
    infoIcon: {
        width: 34,
        height: 34,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radius.sm,
        backgroundColor: colors.primarySoft
    },
    infoCopy: {
        flex: 1
    },
    infoLabel: {
        color: colors.muted,
        fontSize: 10,
        fontWeight: '800',
        letterSpacing: 0.5
    },
    infoValue: {
        color: colors.text,
        fontSize: 13,
        lineHeight: 20,
        fontWeight: '700',
        marginTop: 2
    },
    quoteNote: {
        paddingTop: spacing.md,
        borderTopWidth: 1,
        borderTopColor: colors.border
    },
    quoteText: {
        color: colors.text,
        fontSize: 13,
        lineHeight: 20,
        marginTop: spacing.xs
    },
    secondaryButton: {
        minHeight: 46,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: spacing.sm,
        paddingHorizontal: spacing.md,
        borderWidth: 1,
        borderColor: colors.primary,
        borderRadius: radius.md,
        backgroundColor: colors.surface
    },
    secondaryButtonText: {
        color: colors.primary,
        fontSize: 14,
        fontWeight: '900'
    },
    cancelButton: {
        minHeight: 46,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: spacing.sm,
        paddingHorizontal: spacing.md,
        borderWidth: 1,
        borderColor: colors.error,
        borderRadius: radius.md,
        backgroundColor: colors.surface
    },
    cancelButtonText: {
        color: colors.error,
        fontSize: 14,
        fontWeight: '900'
    },
    extraErrorCard: {
        gap: spacing.sm,
        padding: spacing.md,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md,
        backgroundColor: colors.surface,
        marginTop: spacing.md
    },
    extraErrorText: {
        color: colors.muted,
        fontSize: 12,
        lineHeight: 18
    },
    retryLink: {
        color: colors.primary,
        fontSize: 12,
        fontWeight: '900'
    }
});
export const customerRequestDetailStyles = StyleSheet.create({
    safe: {
        flex: 1,
        backgroundColor: colors.background
    },
    header: {
        minHeight: 68,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: spacing.md,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
        backgroundColor: colors.surface
    },
    backButton: {
        width: 46,
        height: 46,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radius.pill,
        backgroundColor: colors.surface
    },
    headerCopy: {
        flex: 1,
        alignItems: 'center'
    },
    headerTitle: {
        color: colors.text,
        fontSize: 18,
        fontWeight: '900'
    },
    reference: {
        color: colors.muted,
        fontSize: 10,
        fontWeight: '700',
        marginTop: 2
    },
    headerSpacer: {
        width: 46
    },
    errorHeader: {
        padding: spacing.md
    },
    content: {
        padding: spacing.md
    },
    successBanner: {
        padding: spacing.md,
        borderRadius: radius.md,
        color: colors.primary,
        backgroundColor: colors.primarySoft,
        fontSize: 13,
        lineHeight: 19,
        fontWeight: '700',
        marginBottom: spacing.md
    },
    errorBanner: {
        padding: spacing.md,
        borderRadius: radius.md,
        color: colors.error,
        backgroundColor: colors.errorSoft,
        fontSize: 13,
        lineHeight: 19,
        fontWeight: '700',
        marginBottom: spacing.md
    },
    summaryCard: {
        padding: spacing.lg,
        borderRadius: radius.lg,
        backgroundColor: colors.primarySoft
    },
    summaryTopRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing.sm
    },
    eyebrow: {
        color: colors.accent,
        fontSize: 11,
        fontWeight: '900',
        letterSpacing: 1
    },
    requestTitle: {
        color: colors.text,
        fontSize: 25,
        lineHeight: 32,
        fontWeight: '900',
        marginTop: spacing.md
    },
    submittedAt: {
        color: colors.muted,
        fontSize: 12,
        marginTop: spacing.sm
    },
    section: {
        marginTop: spacing.lg
    },
    sectionTitle: {
        color: colors.text,
        fontSize: 19,
        lineHeight: 25,
        fontWeight: '900'
    },
    sectionHint: {
        color: colors.muted,
        fontSize: 12,
        marginTop: 2
    },
    sectionHeadingRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing.md,
        marginBottom: spacing.sm
    },
    card: {
        padding: spacing.md,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.lg,
        backgroundColor: colors.surface,
        gap: spacing.md,
        marginTop: spacing.sm
    },
    descriptionLabel: {
        color: colors.muted,
        fontSize: 10,
        fontWeight: '800',
        letterSpacing: 0.6
    },
    description: {
        color: colors.text,
        fontSize: 15,
        lineHeight: 23
    },
    divider: {
        height: 1,
        backgroundColor: colors.border
    },
    infoRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: spacing.sm
    },
    infoIcon: {
        width: 34,
        height: 34,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radius.sm,
        backgroundColor: colors.primarySoft
    },
    infoCopy: {
        flex: 1
    },
    infoLabel: {
        color: colors.muted,
        fontSize: 10,
        fontWeight: '800',
        letterSpacing: 0.5
    },
    infoValue: {
        color: colors.text,
        fontSize: 13,
        lineHeight: 20,
        fontWeight: '700',
        marginTop: 2
    },
    cardTitle: {
        color: colors.text,
        fontSize: 16,
        lineHeight: 22,
        fontWeight: '900'
    },
    cardCopy: {
        color: colors.muted,
        fontSize: 13,
        lineHeight: 20
    },
    inlineMeta: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing.md,
        paddingTop: spacing.md,
        borderTopWidth: 1,
        borderTopColor: colors.border
    },
    price: {
        color: colors.primary,
        fontSize: 15,
        fontWeight: '900'
    },
    providerRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md
    },
    providerAvatar: {
        width: 52,
        height: 52,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radius.md,
        backgroundColor: colors.primary
    },
    providerInitial: {
        color: colors.white,
        fontSize: 20,
        fontWeight: '900'
    },
    providerCopy: {
        flex: 1
    },
    verifiedRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.xs,
        marginTop: spacing.xs
    },
    verifiedText: {
        color: colors.primary,
        fontSize: 12,
        fontWeight: '800'
    },
    quoteCount: {
        minWidth: 34,
        paddingHorizontal: spacing.sm,
        paddingVertical: spacing.xs,
        borderRadius: radius.pill,
        color: colors.primary,
        backgroundColor: colors.primarySoft,
        fontSize: 13,
        fontWeight: '900',
        textAlign: 'center'
    },
    quoteList: {
        gap: spacing.md
    },
    quoteCard: {
        padding: spacing.md,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.lg,
        backgroundColor: colors.surface,
        gap: spacing.md
    },
    acceptedQuote: {
        borderColor: colors.primary,
        backgroundColor: colors.primarySoft
    },
    quoteHeader: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: spacing.md
    },
    quoteProviderCopy: {
        flex: 1
    },
    acceptedLabel: {
        color: colors.primary,
        fontSize: 10,
        fontWeight: '900',
        letterSpacing: 0.7,
        marginTop: spacing.xs
    },
    quoteStatus: {
        paddingHorizontal: spacing.sm,
        paddingVertical: spacing.xs,
        borderRadius: radius.pill,
        backgroundColor: colors.accentSoft
    },
    quoteStatusAccepted: {
        backgroundColor: colors.primary
    },
    quoteStatusText: {
        color: colors.text,
        fontSize: 10,
        fontWeight: '900'
    },
    quoteStatusTextAccepted: {
        color: colors.white
    },
    quotePrice: {
        color: colors.primary,
        fontSize: 26,
        lineHeight: 32,
        fontWeight: '900'
    },
    quoteMessage: {
        color: colors.text,
        fontSize: 14,
        lineHeight: 21
    },
    quoteActions: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: spacing.sm,
        paddingTop: spacing.sm,
        borderTopWidth: 1,
        borderTopColor: colors.border
    },
    viewProviderButton: {
        minHeight: 44,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: spacing.md,
        borderWidth: 1,
        borderColor: colors.primary,
        borderRadius: radius.md,
        backgroundColor: colors.surface
    },
    viewProviderButtonText: {
        color: colors.primary,
        fontSize: 13,
        fontWeight: '900'
    },
    rejectQuoteButton: {
        minHeight: 44,
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: spacing.md,
        borderWidth: 1,
        borderColor: colors.error,
        borderRadius: radius.md,
        backgroundColor: colors.surface
    },
    rejectQuoteButtonText: {
        color: colors.error,
        fontSize: 13,
        fontWeight: '900'
    },
    acceptQuoteButton: {
        minHeight: 44,
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: spacing.md,
        borderRadius: radius.md,
        backgroundColor: colors.primary
    },
    acceptQuoteButtonText: {
        color: colors.white,
        fontSize: 13,
        fontWeight: '900'
    },
    bookingPanel: {
        gap: spacing.sm,
        padding: spacing.md,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md,
        backgroundColor: colors.primarySoft
    },
    bookingResultRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm
    },
    bookingResultCopy: {
        flex: 1,
        gap: 2
    },
    bookingResultTitle: {
        color: colors.text,
        fontSize: 14,
        fontWeight: '900'
    },
    bookingResultText: {
        color: colors.muted,
        fontSize: 12,
        lineHeight: 18
    },
    bookingErrorText: {
        color: colors.error,
        fontSize: 12,
        lineHeight: 18,
        fontWeight: '700'
    },
    createBookingButton: {
        minHeight: 44,
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: spacing.md,
        borderRadius: radius.md,
        backgroundColor: colors.primary
    },
    createBookingButtonText: {
        color: colors.white,
        fontSize: 13,
        fontWeight: '900'
    },
    emptyCard: {
        alignItems: 'center',
        padding: spacing.xl,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.lg,
        backgroundColor: colors.surface
    },
    emptyTitle: {
        color: colors.text,
        fontSize: 16,
        fontWeight: '900',
        textAlign: 'center',
        marginTop: spacing.sm
    },
    emptyText: {
        color: colors.muted,
        fontSize: 13,
        lineHeight: 20,
        textAlign: 'center',
        marginTop: spacing.xs
    },
    closeButton: {
        minHeight: 52,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: spacing.sm,
        borderWidth: 1,
        borderColor: colors.error,
        borderRadius: radius.md,
        backgroundColor: colors.surface,
        marginTop: spacing.sm
    },
    closeButtonText: {
        color: colors.error,
        fontSize: 14,
        fontWeight: '900'
    },
    buttonPressed: {
        opacity: 0.6
    },
    stateContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        padding: spacing.xl
    },
    stateTitle: {
        color: colors.text,
        fontSize: 20,
        fontWeight: '900',
        textAlign: 'center',
        marginTop: spacing.md
    },
    stateCopy: {
        color: colors.muted,
        fontSize: 14,
        lineHeight: 21,
        textAlign: 'center',
        marginTop: spacing.sm
    },
    retryButton: {
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.sm,
        borderRadius: radius.md,
        backgroundColor: colors.primary,
        marginTop: spacing.lg
    },
    retryButtonText: {
        color: colors.white,
        fontSize: 14,
        fontWeight: '900'
    }
});

export const supportStyles = StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.background },
    header: {
        minHeight: 76,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        paddingHorizontal: spacing.md,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
        backgroundColor: colors.surface
    },
    headerCopy: { flex: 1 },
    eyebrow: { color: colors.primary, fontSize: 11, fontWeight: '900', letterSpacing: 1 },
    title: { color: colors.text, fontSize: 25, fontWeight: '900' },
    backButton: {
        width: 44, height: 44, alignItems: 'center', justifyContent: 'center',
        borderRadius: radius.pill, backgroundColor: colors.primarySoft
    },
    bell: {
        width: 44, height: 44, alignItems: 'center', justifyContent: 'center',
        borderRadius: radius.pill, backgroundColor: colors.primarySoft
    },
    badge: {
        position: 'absolute', right: -3, top: -4, minWidth: 19, height: 19,
        alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4,
        borderRadius: radius.pill, backgroundColor: colors.accent
    },
    badgeText: { color: colors.white, fontSize: 9, fontWeight: '900' },
    listContent: { flexGrow: 1, gap: spacing.sm, padding: spacing.md },
    card: {
        flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md,
        borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg,
        backgroundColor: colors.surface
    },
    cardUnread: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
    avatar: {
        width: 48, height: 48, alignItems: 'center', justifyContent: 'center',
        borderRadius: radius.md, backgroundColor: colors.primarySoft
    },
    avatarText: { color: colors.primary, fontSize: 17, fontWeight: '900' },
    grow: { flex: 1 },
    cardTitle: { color: colors.text, fontSize: 15, lineHeight: 20, fontWeight: '900' },
    cardCopy: { color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: 3 },
    time: { color: colors.muted, fontSize: 10, marginTop: spacing.xs },
    unreadDot: { width: 9, height: 9, borderRadius: radius.pill, backgroundColor: colors.accent },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
    stateTitle: { color: colors.text, fontSize: 20, fontWeight: '900', textAlign: 'center', marginTop: spacing.md },
    stateCopy: { color: colors.muted, fontSize: 14, lineHeight: 21, textAlign: 'center', marginTop: spacing.sm },
    retryButton: { marginTop: spacing.lg, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.md, backgroundColor: colors.primary },
    retryText: { color: colors.white, fontSize: 14, fontWeight: '900' },
    messageList: { flexGrow: 1, gap: spacing.sm, padding: spacing.md },
    bubbleRowOwn: { alignItems: 'flex-end' },
    bubbleRowOther: { alignItems: 'flex-start' },
    bubble: { maxWidth: '82%', padding: spacing.md, borderRadius: radius.lg },
    bubbleOwn: { backgroundColor: colors.primary },
    bubbleOther: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    bubbleTextOwn: { color: colors.white, fontSize: 15, lineHeight: 21 },
    bubbleTextOther: { color: colors.text, fontSize: 15, lineHeight: 21 },
    bubbleTimeOwn: { color: colors.primarySoft, fontSize: 9, marginTop: spacing.xs },
    bubbleTimeOther: { color: colors.muted, fontSize: 9, marginTop: spacing.xs },
    earlierButton: { alignSelf: 'center', paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
    earlierText: { color: colors.primary, fontSize: 13, fontWeight: '900' },
    composer: {
        flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm, padding: spacing.sm,
        borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface
    },
    input: {
        flex: 1, maxHeight: 120, minHeight: 46, paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm, borderWidth: 1, borderColor: colors.border,
        borderRadius: radius.lg, backgroundColor: colors.background, color: colors.text
    },
    sendButton: {
        width: 46, height: 46, alignItems: 'center', justifyContent: 'center',
        borderRadius: radius.pill, backgroundColor: colors.primary
    },
    sendDisabled: { opacity: 0.45 },
    error: { color: colors.error, fontSize: 12, lineHeight: 18, paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
    tabs: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.md, paddingTop: spacing.sm },
    tab: { flex: 1, alignItems: 'center', paddingVertical: spacing.sm, borderRadius: radius.pill, backgroundColor: colors.surface },
    tabActive: { backgroundColor: colors.primary },
    tabText: { color: colors.text, fontSize: 12, fontWeight: '900' },
    tabTextActive: { color: colors.white },
    responseInput: {
        minHeight: 92, marginTop: spacing.sm, padding: spacing.md, borderWidth: 1,
        borderColor: colors.border, borderRadius: radius.md, color: colors.text,
        backgroundColor: colors.background, textAlignVertical: 'top'
    },
    actionRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
    secondaryAction: { flex: 1, alignItems: 'center', padding: spacing.sm, borderWidth: 1, borderColor: colors.primary, borderRadius: radius.md },
    primaryAction: { flex: 1, alignItems: 'center', padding: spacing.sm, borderRadius: radius.md, backgroundColor: colors.primary },
    secondaryActionText: { color: colors.primary, fontWeight: '900' },
    primaryActionText: { color: colors.white, fontWeight: '900' }
});
export const languageSelectorStyles = StyleSheet.create({
    container: { gap: spacing.xs },
    label: { color: colors.muted, fontSize: 12, fontWeight: '800' },
    options: { flexDirection: 'row', gap: spacing.sm },
    option: {
        flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.sm,
        borderWidth: 1, borderColor: colors.border, borderRadius: radius.pill, backgroundColor: colors.surface
    },
    optionSelected: { borderColor: colors.primary, backgroundColor: colors.primary },
    optionPressed: { opacity: 0.8 },
    optionText: { color: colors.text, fontSize: 14, fontWeight: '800' },
    optionTextSelected: { color: colors.white }
});
