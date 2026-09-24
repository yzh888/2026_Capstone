import { customerSearchStyles as styles } from '@/src/styles';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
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

const quickPrompts = [
  'Affordable plumber tomorrow morning',
  'Washing machine repair',
  'Verified electrician nearby',
  'Home cleaning this weekend',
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
  const tabBarHeight = useBottomTabBarHeight();
  const [query, setQuery] = useState('');
  const [location, setLocation] = useState<SearchLocation | null>(null);
  const [radiusKm, setRadiusKm] = useState('10');
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoriesStatus, setCategoriesStatus] = useState<'loading' | 'success' | 'error'>('loading');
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
      setError('Enter a service or describe what you need.');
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
            <Text style={styles.eyebrow}>LOCAL HELP, MADE SIMPLE</Text>
            <Text style={styles.title}>What do you need help with?</Text>
            <Text style={styles.subtitle}>
              Describe the job naturally. Add a location to enable AI-ranked recommendations.
            </Text>
          </View>

          <View style={styles.searchCard}>
            <Text style={styles.label}>Service need</Text>
            <View style={[styles.queryRow, error ? styles.queryRowError : null]}>
              <MaterialIcons color={colors.primary} name="search" size={25} />
              <TextInput
                accessibilityLabel="Service search"
                multiline
                onChangeText={(value) => {
                  setQuery(value);
                  setError('');
                }}
                onSubmitEditing={submitSearch}
                placeholder="e.g. Affordable plumber tomorrow morning"
                placeholderTextColor={colors.muted}
                returnKeyType="search"
                style={styles.queryInput}
                value={query}
              />
              {query ? (
                <Pressable accessibilityLabel="Clear search" hitSlop={10} onPress={() => setQuery('')}>
                  <MaterialIcons color={colors.muted} name="close" size={21} />
                </Pressable>
              ) : null}
            </View>
            {error ? <Text style={styles.error}>{error}</Text> : null}

            <Text style={[styles.label, styles.locationLabel]}>Location</Text>
            <LocationAutocomplete onChange={setLocation} value={location} />

            {location ? (
              <View style={styles.radiusSection}>
                <Text style={styles.label}>Search radius</Text>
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
              <Text style={styles.searchButtonText}>Search services</Text>
            </Pressable>
          </View>

          <View style={styles.sectionHeading}>
            <View>
              <Text style={styles.eyebrow}>BROWSE SERVICES</Text>
              <Text style={styles.sectionTitle}>Popular categories</Text>
            </View>
            <Pressable onPress={() => router.push({ pathname: '/search-results', params: { page: '1' } })}>
              <Text style={styles.link}>View all</Text>
            </Pressable>
          </View>

          {categoriesStatus === 'loading' ? <ActivityIndicator color={colors.primary} /> : null}
          {categoriesStatus === 'error' ? (
            <Text style={styles.muted}>Categories are temporarily unavailable.</Text>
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
                      {category.name
                        .split(/[\s-]+/)
                        .slice(0, 2)
                        .map((word) => word[0])
                        .join('')
                        .toUpperCase()}
                    </Text>
                  </View>
                  <Text numberOfLines={2} style={styles.categoryName}>{category.name}</Text>
                  {/* <MaterialIcons color={colors.primary} name="arrow-forward" size={18} /> */}
                </Pressable>
              ))}
            </View>
          ) : null}

          <View style={styles.sectionHeading}>
            <View>
              <Text style={styles.eyebrow}>NEED A STARTING POINT?</Text>
              <Text style={styles.sectionTitle}>Try a quick prompt</Text>
            </View>
          </View>
          <View style={styles.promptList}>
            {quickPrompts.map((prompt) => (
              <Pressable
                key={prompt}
                onPress={() => {
                  setQuery(prompt);
                  setError('');
                }}
                style={({ pressed }) => [styles.prompt, pressed && styles.cardPressed]}>
                <Text style={styles.promptText}>{prompt}</Text>
                <MaterialIcons color={colors.primary} name="north-east" size={18} />
              </Pressable>
            ))}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
