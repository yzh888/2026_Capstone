import { customerSearchStyles as styles } from '@/src/styles';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { searchApi } from '@/src/api/search';
import { LocationAutocomplete } from '@/src/components/search/LocationAutocomplete';
import { colors, spacing } from '@/src/theme';
import type { Category, SearchLocation, SearchRouteParams } from '@/src/types/search';
import { categoryLabel, initialsText, upperText } from '@/src/utils/searchText';

// The label is translated, but a tapped prompt fills the search field with the English
// query because the backend search parser only understands English.
export const quickPrompts = [
  { labelKey: 'search.home.prompts.plumberTomorrow', query: 'Affordable plumber tomorrow morning' },
  { labelKey: 'search.home.prompts.washingMachine', query: 'Washing machine repair' },
  { labelKey: 'search.mobile.prompts.electricianNearby', query: 'Verified electrician nearby' },
  { labelKey: 'search.home.prompts.cleaningWeekend', query: 'Home cleaning this weekend' },
] as const;

const popularCategorySlugs = [
  'cleaning',
  'electrician',
  'plumbing',
  'locksmith',
  'air-conditioner-maintenance',
  'home-appliance-repair',
] as const;

function resultParams(
  query: string,
  location: SearchLocation | null,
  radiusKm: string,
  categoryId?: string,
): SearchRouteParams {
  return {
    q: query,
    categoryId,
    page: '1',
    ...(location
      ? {
          location: location.label,
          lat: String(location.latitude),
          lng: String(location.longitude),
          radiusKm,
        }
      : {}),
  };
}

export default function CustomerSearchScreen() {
  const { t } = useTranslation();
  const tabBarHeight = useBottomTabBarHeight();
  const [query, setQuery] = useState('');
  const [location, setLocation] = useState<SearchLocation | null>(null);
  const [radiusKm, setRadiusKm] = useState('10');
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoriesStatus, setCategoriesStatus] = useState<'loading' | 'success' | 'error'>('loading');
  // Holds a translation key so the message follows a language change.
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    searchApi
      .categories(controller.signal)
      .then(({ categories: nextCategories }) => {
        setCategories(nextCategories.filter((category) => category.isActive));
        setCategoriesStatus('success');
      })
      .catch((requestError: unknown) => {
        if (requestError instanceof Error && requestError.name === 'AbortError') return;
        setCategoriesStatus('error');
      });
    return () => controller.abort();
  }, []);

  const openResults = (nextQuery: string, categoryId?: string) => {
    router.push({ pathname: '/search-results', params: resultParams(nextQuery, location, radiusKm, categoryId) });
  };

  const submitSearch = () => {
    const trimmedQuery = query.trim();
    if (!trimmedQuery) {
      setError('search.home.emptyQuery');
      return;
    }
    setError('');
    openResults(trimmedQuery);
  };

  const popularCategories = popularCategorySlugs
    .map((slug) => categories.find((category) => category.slug === slug))
    .filter((category): category is Category => Boolean(category));

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.safe}>
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: tabBarHeight + spacing.lg }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <View style={styles.header}>
            <Text style={styles.eyebrow}>{upperText(t('search.mobile.searchHome.eyebrow'))}</Text>
            <Text style={styles.title}>{t('search.mobile.searchHome.title')}</Text>
            <Text style={styles.subtitle}>{t('search.mobile.searchHome.subtitle')}</Text>
          </View>

          <View style={styles.searchCard}>
            <Text style={styles.label}>{t('search.mobile.searchHome.serviceNeed')}</Text>
            <View style={[styles.queryRow, error ? styles.queryRowError : null]}>
              <MaterialIcons color={colors.primary} name="search" size={25} />
              <TextInput
                accessibilityLabel={t('search.home.panelLabel')}
                multiline
                onChangeText={(value) => {
                  setQuery(value);
                  setError('');
                }}
                onSubmitEditing={submitSearch}
                placeholder={t('search.mobile.searchHome.placeholder')}
                placeholderTextColor={colors.muted}
                returnKeyType="search"
                style={styles.queryInput}
                value={query}
              />
              {query ? (
                <Pressable accessibilityLabel={t('search.mobile.clearSearch')} hitSlop={10} onPress={() => setQuery('')}>
                  <MaterialIcons color={colors.muted} name="close" size={21} />
                </Pressable>
              ) : null}
            </View>
            {error ? <Text style={styles.error}>{t(error)}</Text> : null}

            <Text style={[styles.label, styles.locationLabel]}>{t('search.common.location')}</Text>
            <LocationAutocomplete onChange={setLocation} value={location} />

            {location ? (
              <View style={styles.radiusSection}>
                <Text style={styles.label}>{t('search.common.searchRadius')}</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <View style={styles.chipRow}>
                    {['5', '10', '20', '50'].map((radiusValue) => (
                      <Pressable
                        key={radiusValue}
                        onPress={() => setRadiusKm(radiusValue)}
                        style={[styles.chip, radiusKm === radiusValue && styles.chipSelected]}>
                        <Text style={[styles.chipText, radiusKm === radiusValue && styles.chipTextSelected]}>
                          {radiusValue} km
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </ScrollView>
              </View>
            ) : null}

            <Pressable
              accessibilityRole="button"
              onPress={submitSearch}
              style={({ pressed }) => [styles.searchButton, pressed && styles.searchButtonPressed]}>
              <MaterialIcons color={colors.white} name="search" size={21} />
              <Text style={styles.searchButtonText}>{t('search.mobile.searchServices')}</Text>
            </Pressable>
          </View>

          <View style={styles.sectionHeading}>
            <View>
              <Text style={styles.eyebrow}>{upperText(t('search.home.browseEyebrow'))}</Text>
              <Text style={styles.sectionTitle}>{t('search.home.categoriesTitle')}</Text>
            </View>
            <Pressable onPress={() => router.push({ pathname: '/search-results', params: { page: '1' } })}>
              <Text style={styles.link}>{t('search.mobile.viewAll')}</Text>
            </Pressable>
          </View>

          {categoriesStatus === 'loading' ? <ActivityIndicator color={colors.primary} /> : null}
          {categoriesStatus === 'error' ? (
            <Text style={styles.muted}>{t('search.filters.categoriesError')}</Text>
          ) : null}
          {popularCategories.length > 0 ? (
            <View style={styles.categoryGrid}>
              {popularCategories.map((category) => (
                <Pressable
                  key={category.id}
                  onPress={() => openResults(category.name, category.id)}
                  style={({ pressed }) => [styles.categoryCard, pressed && styles.cardPressed]}>
                  <View style={styles.categoryIcon}>
                    <Text style={styles.categoryMark}>
                      {initialsText(categoryLabel(category.name, category.slug))}
                    </Text>
                  </View>
                  <Text numberOfLines={2} style={styles.categoryName}>{categoryLabel(category.name, category.slug)}</Text>
                  {/* <MaterialIcons color={colors.primary} name="arrow-forward" size={18} /> */}
                </Pressable>
              ))}
            </View>
          ) : null}

          <View style={styles.sectionHeading}>
            <View>
              <Text style={styles.eyebrow}>{upperText(t('search.home.promptsEyebrow'))}</Text>
              <Text style={styles.sectionTitle}>{t('search.home.promptsTitle')}</Text>
            </View>
          </View>
          <View style={styles.promptList}>
            {quickPrompts.map((prompt) => {
              const label = t(prompt.labelKey);
              return (
                <Pressable
                  key={prompt.labelKey}
                  onPress={() => {
                    setQuery(prompt.query);
                    setError('');
                  }}
                  style={({ pressed }) => [styles.prompt, pressed && styles.cardPressed]}>
                  <Text style={styles.promptText}>{label}</Text>
                  <MaterialIcons color={colors.primary} name="north-east" size={18} />
                </Pressable>
              );
            })}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
