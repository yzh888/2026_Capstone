import { useState } from 'react';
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
import { supportContact } from '@/src/utils/supportContact';
import { colors, radius, spacing } from '@/src/theme';

export default function HelpCenterScreen() {
  const [category, setCategory] = useState('all');
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const visible = faqs.filter(
    (item) =>
      (category === 'all' || category === item.category) &&
      `${item.question} ${item.answer}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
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
      Alert.alert(
        'Could not open support',
        'Please try again or check whether an email or browser app is available.',
      );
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
          How can we help?
        </Text>
        <Text style={styles.copy}>
          Answers and practical steps for customers and local professionals.
        </Text>
        {guides.map((guide) => (
          <View style={styles.card} key={guide.id}>
            <Text accessibilityRole="header" style={styles.heading}>
              {guide.title}
            </Text>
            {guide.steps.map((step, index) => (
              <Text key={step} style={styles.copy}>
                {index + 1}. {step}
              </Text>
            ))}
          </View>
        ))}
        <Text accessibilityRole="header" style={styles.heading}>
          Frequently asked questions
        </Text>
        <Text style={styles.label}>Search questions</Text>
        <TextInput
          accessibilityLabel="Search questions"
          autoCapitalize="none"
          value={query}
          onChangeText={setQuery}
          placeholder="Try quotes or bookings"
          placeholderTextColor={colors.muted}
          style={styles.input}
        />
        <View style={styles.categories}>
          {[{ id: 'all', label: 'All questions' }, ...helpCategories].map(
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
                  {item.label}
                </Text>
              </Pressable>
            ),
          )}
        </View>
        <Text accessibilityLiveRegion="polite" style={styles.copy}>
          {visible.length} questions found
        </Text>
        {visible.length ? (
          visible.map((item) => {
            const open = expanded.includes(item.id);
            return (
              <View style={styles.card} key={item.id}>
                <Pressable
                  accessibilityRole="button"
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
            <Text style={styles.heading}>No matching questions</Text>
            <Text style={styles.copy}>
              Try a different phrase or browse all questions.
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setQuery('');
                setCategory('all');
              }}
              style={styles.category}
            >
              <Text style={styles.categoryText}>Clear search and filters</Text>
            </Pressable>
          </View>
        )}
        <View style={[styles.card, styles.support]}>
          <Text accessibilityRole="header" style={styles.heading}>
            Contact Support
          </Text>
          <Text style={styles.copy}>
            Include the page name, what you were trying to do and any error
            message. Do not include passwords, card details or identity
            documents.
          </Text>
          {contact ? (
            <Pressable
              accessibilityRole="link"
              accessibilityState={{ disabled: busy, busy }}
              disabled={busy}
              onPress={() => void openSupport()}
              style={styles.category}
            >
              <Text style={styles.categoryText}>
                {busy ? 'Opening support…' : 'Contact Support →'}
              </Text>
            </Pressable>
          ) : (
            <Text style={styles.copy}>
              Direct support is not available yet. You can use the guides and
              troubleshooting answers above.
            </Text>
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
