import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { faqs, guides, helpCategories } from '@/src/content/help';
import i18n, { formatLocale } from '@/src/i18n';
import { supportContact } from '@/src/utils/supportContact';
import { colors, radius, spacing } from '@/src/theme';

type LocalizedFaq = { id: string; category: string; question: string; answer: string };

/** FAQ text in the current language; English from content/help.ts is the fallback. */
export function localizedFaqs(): LocalizedFaq[] {
  return faqs.map((item) => ({
    id: item.id,
    category: item.category,
    question: i18n.t(`help.faqs.${item.id}.question`, { defaultValue: item.question }),
    answer: i18n.t(`help.faqs.${item.id}.answer`, { defaultValue: item.answer }),
  }));
}

/** Matches the query against the text shown in the current language (Turkish-aware lower case). */
export function filterFaqs(items: LocalizedFaq[], query: string, category: string) {
  const locale = formatLocale();
  const needle = query.trim().toLocaleLowerCase(locale);
  return items.filter(
    (item) =>
      (category === 'all' || category === item.category) &&
      `${item.question} ${item.answer}`.toLocaleLowerCase(locale).includes(needle),
  );
}

export default function HelpCenterScreen() {
  const { t } = useTranslation();
  const [category, setCategory] = useState('all');
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  // Recomputed on every render, so a language change re-runs the search in the new language.
  const visible = filterFaqs(localizedFaqs(), query, category);
  const contact = supportContact(
    process.env.EXPO_PUBLIC_SUPPORT_EMAIL,
    process.env.EXPO_PUBLIC_SUPPORT_URL,
  );
  const openSupport = async () => {
    if (!contact || busy) return;
    setBusy(true);
    try {
      await Linking.openURL(contact);
    } catch {
      Alert.alert(t('help.openFailedTitle'), t('help.openFailedBody'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <SafeAreaView edges={['bottom']} style={styles.safe}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
      >
        <Text accessibilityRole="header" style={styles.title}>
          {t('help.title')}
        </Text>
        <Text style={styles.copy}>
          {t('help.intro')}
        </Text>
        {guides.map((guide) => (
          <View style={styles.card} key={guide.id}>
            <Text accessibilityRole="header" style={styles.heading}>
              {t(`help.guides.${guide.id}.title`, { defaultValue: guide.title })}
            </Text>
            {guide.steps.map((step, index) => (
              <Text key={step} style={styles.copy}>
                {index + 1}.{' '}
                {t(`help.guides.${guide.id}.steps.${index + 1}`, { defaultValue: step })}
              </Text>
            ))}
          </View>
        ))}
        <Text accessibilityRole="header" style={styles.heading}>
          {t('help.faqHeading')}
        </Text>
        <Text style={styles.label}>{t('help.searchLabel')}</Text>
        <TextInput
          accessibilityLabel={t('help.searchLabel')}
          autoCapitalize="none"
          value={query}
          onChangeText={setQuery}
          placeholder={t('help.searchPlaceholder')}
          placeholderTextColor={colors.muted}
          style={styles.input}
        />
        <View style={styles.categories}>
          {[{ id: 'all', label: t('help.allQuestions') }, ...helpCategories].map(
            (item) => (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityState={{ selected: category === item.id }}
                onPress={() => setCategory(item.id)}
                style={[
                  styles.category,
                  category === item.id && styles.selected,
                ]}
              >
                <Text
                  style={[
                    styles.categoryText,
                    category === item.id && styles.selectedText,
                  ]}
                >
                  {t(`help.categories.${item.id}`, { defaultValue: item.label })}
                </Text>
              </Pressable>
            ),
          )}
        </View>
        <Text accessibilityLiveRegion="polite" style={styles.copy}>
          {t('help.resultCount', { count: visible.length })}
        </Text>
        {visible.length ? (
          visible.map((item) => {
            const open = expanded.includes(item.id);
            return (
              <View style={styles.card} key={item.id}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityHint={t('help.expandHint')}
                  accessibilityState={{ expanded: open }}
                  onPress={() =>
                    setExpanded((current) =>
                      open
                        ? current.filter((id) => id !== item.id)
                        : [...current, item.id],
                    )
                  }
                  style={styles.question}
                >
                  <Text style={styles.questionText}>
                    {item.question} {open ? '−' : '+'}
                  </Text>
                </Pressable>
                {open && <Text style={styles.copy}>{item.answer}</Text>}
              </View>
            );
          })
        ) : (
          <View style={styles.card}>
            <Text style={styles.heading}>{t('help.emptyTitle')}</Text>
            <Text style={styles.copy}>{t('help.emptyBody')}</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setQuery('');
                setCategory('all');
              }}
              style={styles.category}
            >
              <Text style={styles.categoryText}>{t('help.clearFilters')}</Text>
            </Pressable>
          </View>
        )}
        <View style={[styles.card, styles.support]}>
          <Text accessibilityRole="header" style={styles.heading}>
            {t('help.contactHeading')}
          </Text>
          <Text style={styles.copy}>{t('help.contactBody')}</Text>
          {contact ? (
            <Pressable
              accessibilityRole="link"
              accessibilityState={{ disabled: busy, busy }}
              disabled={busy}
              onPress={() => void openSupport()}
              style={styles.category}
            >
              <Text style={styles.categoryText}>
                {busy ? t('help.opening') : t('help.contactAction')}
              </Text>
            </Pressable>
          ) : (
            <Text style={styles.copy}>{t('help.notConfigured')}</Text>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: {
    padding: spacing.md,
    gap: spacing.md,
    width: '100%',
    maxWidth: 840,
    alignSelf: 'center',
  },
  title: { fontSize: 30, fontWeight: '800', color: colors.text },
  heading: { fontSize: 20, fontWeight: '700', color: colors.text },
  copy: { fontSize: 16, lineHeight: 25, color: '#53615d' },
  label: { fontSize: 16, fontWeight: '600', color: colors.text },
  input: {
    borderWidth: 1,
    borderColor: colors.muted,
    borderRadius: radius.sm,
    minHeight: 48,
    padding: spacing.md,
    backgroundColor: colors.surface,
    color: colors.text,
    fontSize: 16,
  },
  card: {
    padding: spacing.md,
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  categories: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  category: {
    minHeight: 48,
    padding: 12,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.primary,
    justifyContent: 'center',
  },
  categoryText: {
    color: colors.primaryPressed,
    fontSize: 16,
    fontWeight: '600',
  },
  selected: { backgroundColor: colors.primaryPressed },
  selectedText: { color: colors.white },
  question: { minHeight: 48, justifyContent: 'center' },
  questionText: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '700',
    lineHeight: 26,
  },
  support: { backgroundColor: colors.primarySoft },
});
