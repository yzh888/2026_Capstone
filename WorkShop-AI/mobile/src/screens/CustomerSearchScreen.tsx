import { customerSearchStyles as styles } from '@/src/styles';
import DateTimePicker from '@react-native-community/datetimepicker';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { searchApi } from '@/src/api/search';
import { LocationAutocomplete } from '@/src/components/search/LocationAutocomplete';
import { colors, spacing } from '@/src/theme';
import type { Category, SearchLocation, SearchRouteParams } from '@/src/types/search';
import { useSearchConditions } from '@/src/utils/searchNavigation';
import { cleanSearchValues, routeSearchParams, searchLocationFromParams, validSearchDate } from '@/src/utils/plainSearch';
import { categoryLabel, initialsText, upperText } from '@/src/utils/searchText';

export const quickPrompts = [
  { labelKey: 'search.home.prompts.cleaning', query: 'House cleaning' },
  { labelKey: 'search.home.prompts.plumbing', query: 'Plumbing' },
  { labelKey: 'search.home.prompts.electrician', query: 'Electrician' },
  { labelKey: 'search.home.prompts.appliance', query: 'Appliance repair' },
] as const;

const popularCategorySlugs = [
  'cleaning',
  'electrician',
  'plumbing',
  'locksmith',
  'air-conditioner-maintenance',
  'home-appliance-repair',
] as const;

export default function CustomerSearchScreen() {
  const { t, i18n } = useTranslation();
  const tabBarHeight = useBottomTabBarHeight();
  const committed = useSearchConditions();
  const rawParams = useLocalSearchParams();
  const params = routeSearchParams(rawParams);
  delete params.availableTime;
  const paramsKey = JSON.stringify(params);
  const [baseParams, setBaseParams] = useState<SearchRouteParams>(params);
  const [query, setQuery] = useState(params.q ?? '');
  const [location, setLocation] = useState<SearchLocation | null>(() => searchLocationFromParams(params));
  const [radiusKm, setRadiusKm] = useState(params.radiusKm ?? '10');
  const [availableOn, setAvailableOn] = useState(params.availableOn ?? '');
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const selectedDate = validSearchDate(availableOn)
    ? new Date(`${availableOn}T00:00:00`) : today;
  const dateValue = selectedDate < today ? today : selectedDate;
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoriesStatus, setCategoriesStatus] = useState<'loading' | 'success' | 'error'>('loading');
  // Holds a translation key so the message follows a language change.
  const [error, setError] = useState('');

  useEffect(() => {
    setBaseParams(params); setQuery(params.q ?? ''); setLocation(searchLocationFromParams(params)); setRadiusKm(params.radiusKm ?? '10');
    setAvailableOn(params.availableOn ?? ''); setError('');
  }, [paramsKey]);

  useEffect(() => {
    if (!committed) return;
    setBaseParams(committed); setQuery(committed.q ?? ''); setLocation(searchLocationFromParams(committed)); setRadiusKm(committed.radiusKm ?? '10');
    setAvailableOn(committed.availableOn ?? ''); setError('');
  }, [committed]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    searchApi
      .categories(controller.signal)
      .then(({ categories: nextCategories }) => {
        if (!active) return;
        setCategories(nextCategories.filter((category) => category.isActive));
        setCategoriesStatus('success');
      })
      .catch((requestError: unknown) => {
        if (!active) return;
        if (requestError instanceof Error && requestError.name === 'AbortError') return;
        setCategoriesStatus('error');
      });
    return () => { active = false; controller.abort(); };
  }, []);

  const openResults = (categoryId = baseParams.categoryId, keyword = query) => {
    if (availableOn && !validSearchDate(availableOn)) { setError('search.mobile.filters.dateInvalid'); return; }
    const next: SearchRouteParams = {
      ...baseParams, q: keyword, categoryId, page: '1', availableOn, availableTime: undefined,
      location: location?.label, lat: location ? String(location.latitude) : undefined,
      lng: location ? String(location.longitude) : undefined, radiusKm: location ? radiusKm : undefined,
    };
    setError('');
    const clean = cleanSearchValues(next);
    router.setParams({ ...Object.fromEntries(Object.keys(rawParams).map(key => [key, ''])), ...clean });
    router.push({ pathname: '/search-results', params: clean });
  };
  const submitSearch = () => openResults();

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
          </View>

          <View style={styles.searchCard}>
            <Text style={styles.label}>{t('search.mobile.searchHome.serviceNeed')}</Text>
            <View style={[styles.queryRow, error ? styles.queryRowError : null]}>
              <MaterialIcons color={colors.primary} name="search" size={25} />
              <TextInput
                accessibilityLabel={t('search.home.panelLabel')}
                maxLength={200}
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
            <LocationAutocomplete preserveInputOnInvalidate onChange={next => { setLocation(next); if (!next) setRadiusKm('10'); }} value={location} />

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

            <View style={styles.radiusSection}>
              <View style={dateStyles.heading}><Text style={styles.label}>{t('search.filters.specificDate')}</Text><Text style={dateStyles.optional}>{t('search.home.dateOptional')}</Text></View>
              <View style={dateStyles.field}>
                <Pressable accessibilityRole="button" accessibilityLabel={`${t('search.filters.specificDate')}: ${availableOn ? selectedDate.toLocaleDateString(i18n.language === 'tr' ? 'tr-TR' : 'en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : t('search.filters.anyDate')}`} onPress={() => setDatePickerOpen(open => !open)} style={dateStyles.trigger}>
                  <MaterialIcons color={colors.primary} name="calendar-today" size={21} />
                  <Text style={[dateStyles.value, !availableOn && dateStyles.placeholder]}>{availableOn ? selectedDate.toLocaleDateString(i18n.language === 'tr' ? 'tr-TR' : 'en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : t('search.filters.anyDate')}</Text>
                </Pressable>
                {availableOn ? <Pressable accessibilityRole="button" accessibilityLabel={t('search.home.clearDate')} hitSlop={8} onPress={() => { setAvailableOn(''); setDatePickerOpen(false); setError(''); }} style={dateStyles.clear}><MaterialIcons color={colors.muted} name="close" size={21} /></Pressable> : null}
              </View>
              {datePickerOpen ? <DateTimePicker value={dateValue} mode="date" minimumDate={today} display={Platform.OS === 'ios' ? 'inline' : 'default'} onChange={(event, date) => {
                if (Platform.OS !== 'ios') setDatePickerOpen(false);
                if (event.type !== 'set' || !date || date < today) return;
                setAvailableOn(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`);
                setError('');
              }} /> : null}
            </View>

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
            <Pressable onPress={() => openResults()}>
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
                  onPress={() => openResults(category.id)}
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

const dateStyles = StyleSheet.create({
  heading: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 6 },
  optional: { color: colors.muted, fontSize: 11 },
  field: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.surface, minHeight: 52 },
  trigger: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, minHeight: 52 },
  value: { flex: 1, color: colors.text, fontSize: 14 },
  placeholder: { color: colors.muted },
  clear: { padding: 14 },
});
