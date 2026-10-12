import { customerSearchResultsStyles as styles } from '@/src/styles';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ApiError } from '@/src/api/client';
import { searchApi, searchWithWebBehavior, type SearchLoadResult } from '@/src/api/search';
import { SearchFiltersModal } from '@/src/components/search/SearchFiltersModal';
import { SearchResultCard } from '@/src/components/search/SearchResultCard';
import { colors, spacing } from '@/src/theme';
import {
  cacheSearchResult,
  cachedSearchResult,
  comparisonSelectionIds,
  setComparisonSelection,
} from '@/src/utils/searchComparison';
import type {
  Category,
  RecommendationResponse,
  SearchQuery,
  SearchRouteParams,
  SearchSort,
} from '@/src/types/search';

const paramKeys: (keyof SearchRouteParams)[] = [
  'q',
  'categoryId',
  'location',
  'lat',
  'lng',
  'radiusKm',
  'minPrice',
  'maxPrice',
  'minRating',
  'availableOn',
  'availableTime',
  'verificationStatus',
  'sort',
  'page',
  'limit',
];

const sortOptions: { label: string; value: SearchSort }[] = [
  { label: 'Newest', value: 'newest' },
  { label: 'Price ↑', value: 'price_asc' },
  { label: 'Price ↓', value: 'price_desc' },
  { label: 'Rating', value: 'rating_desc' },
  { label: 'Distance', value: 'distance_asc' },
];

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function optionalNumber(value?: string) {
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function queryFromParams(params: SearchRouteParams): SearchQuery {
  const lat = optionalNumber(params.lat);
  const lng = optionalNumber(params.lng);
  const hasCoordinates = lat !== undefined && lng !== undefined;
  const minPrice = optionalNumber(params.minPrice);
  const maxPriceCandidate = optionalNumber(params.maxPrice);
  const maxPrice = minPrice !== undefined && maxPriceCandidate !== undefined && maxPriceCandidate < minPrice
    ? undefined
    : maxPriceCandidate;
  const requestedSort = sortOptions.some((option) => option.value === params.sort)
    ? (params.sort as SearchSort)
    : undefined;

  return {
    q: params.q?.trim() || undefined,
    categoryId: params.categoryId || undefined,
    lat: hasCoordinates ? lat : undefined,
    lng: hasCoordinates ? lng : undefined,
    radiusKm: hasCoordinates ? optionalNumber(params.radiusKm) : undefined,
    minPrice,
    maxPrice,
    minRating: optionalNumber(params.minRating),
    availableOn: /^\d{4}-\d{2}-\d{2}$/.test(params.availableOn ?? '') ? params.availableOn : undefined,
    availableTime: params.availableOn ? params.availableTime : undefined,
    verificationStatus: params.verificationStatus === 'verified' ? 'verified' : undefined,
    sort: requestedSort === 'distance_asc' && !hasCoordinates ? undefined : requestedSort,
    page: optionalNumber(params.page) ?? 1,
    limit: optionalNumber(params.limit),
  };
}

function cleanParams(params: SearchRouteParams) {
  return Object.fromEntries(
    Object.entries(params).filter((entry): entry is [string, string] => Boolean(entry[1])),
  );
}

function activeFilterCount(params: SearchRouteParams) {
  return [
    params.categoryId,
    params.location,
    params.minPrice || params.maxPrice,
    params.minRating,
    params.availableOn,
    params.verificationStatus,
  ].filter(Boolean).length;
}

export default function CustomerSearchResultsScreen() {
  const rawParams = useLocalSearchParams() as Record<string, string | string[] | undefined>;
  const tabBarHeight = useBottomTabBarHeight();
  const params = useMemo(() => {
    const next: SearchRouteParams = {};
    paramKeys.forEach((key) => {
      next[key] = firstValue(rawParams[key]);
    });
    return next;
  }, [rawParams]);
  const paramsKey = paramKeys.map((key) => `${key}:${params[key] ?? ''}`).join('|');
  const query = useMemo(() => queryFromParams({
    q: params.q,
    categoryId: params.categoryId,
    lat: params.lat,
    lng: params.lng,
    radiusKm: params.radiusKm,
    minPrice: params.minPrice,
    maxPrice: params.maxPrice,
    minRating: params.minRating,
    availableOn: params.availableOn,
    availableTime: params.availableTime,
    verificationStatus: params.verificationStatus,
    sort: params.sort,
    page: params.page,
    limit: params.limit,
  }), [
    params.availableOn,
    params.availableTime,
    params.categoryId,
    params.lat,
    params.limit,
    params.lng,
    params.maxPrice,
    params.minPrice,
    params.minRating,
    params.page,
    params.q,
    params.radiusKm,
    params.sort,
    params.verificationStatus,
  ]);

  const [queryInput, setQueryInput] = useState(params.q ?? '');
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoriesStatus, setCategoriesStatus] = useState<'loading' | 'success' | 'error'>('loading');
  const [result, setResult] = useState<SearchLoadResult | null>(() => cachedSearchResult(paramsKey));
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [comparisonIds, setComparisonIds] = useState<string[]>(() => comparisonSelectionIds(paramsKey));
  const [comparisonMessage, setComparisonMessage] = useState('');

  useEffect(() => {
    setQueryInput(params.q ?? '');
  }, [params.q]);

  useEffect(() => {
    setComparisonIds(comparisonSelectionIds(paramsKey));
    setComparisonMessage('');
  }, [paramsKey]);

  useEffect(() => {
    const controller = new AbortController();
    searchApi
      .categories(controller.signal)
      .then(({ categories: nextCategories }) => {
        setCategories(nextCategories.filter((category) => category.isActive));
        setCategoriesStatus('success');
      })
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === 'AbortError') return;
        setCategoriesStatus('error');
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (categoriesStatus === 'loading') return undefined;
    const cached = cachedSearchResult(paramsKey);
    if (cached) {
      setResult(cached);
      setStatus('success');
      return undefined;
    }
    const controller = new AbortController();
    setStatus('loading');
    setErrorMessage('');
    searchWithWebBehavior(query, categories, controller.signal)
      .then((nextResult) => {
        cacheSearchResult(paramsKey, nextResult);
        setResult(nextResult);
        setStatus('success');
      })
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === 'AbortError') return;
        setErrorMessage(error instanceof ApiError ? error.message : 'Unable to load services. Try again.');
        setStatus('error');
      });
    return () => controller.abort();
  }, [categories, categoriesStatus, paramsKey, query, retryCount]);

  const navigateWith = (next: SearchRouteParams) => {
    router.replace({ pathname: '/search-results', params: cleanParams(next) });
  };

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const nextResult = await searchWithWebBehavior(query, categories);
      cacheSearchResult(paramsKey, nextResult);
      setResult(nextResult);
      setStatus('success');
      setErrorMessage('');
    } catch (error) {
      setErrorMessage(error instanceof ApiError ? error.message : 'Unable to refresh services.');
      setStatus('error');
    } finally {
      setRefreshing(false);
    }
  }, [categories, paramsKey, query]);

  const submitQuery = () => {
    navigateWith({
      ...params,
      q: queryInput.trim() || undefined,
      categoryId: undefined,
      page: '1',
    });
  };

  const changeSort = (sort: SearchSort) => {
    if (sort === 'distance_asc' && (!params.lat || !params.lng)) return;
    navigateWith({ ...params, sort: sort === 'newest' ? undefined : sort, page: '1' });
  };

  const response = result?.response;
  const results = response?.results ?? [];
  const pagination = response?.pagination;
  const aiResponse = result?.source === 'ai' ? (response as RecommendationResponse) : null;
  const filterCount = activeFilterCount(params);
  const selectedSort = query.sort ?? 'newest';

  const toggleComparison = (serviceId: string) => {
    const selected = comparisonIds.includes(serviceId);
    if (!selected && comparisonIds.length >= 3) {
      setComparisonMessage('You can compare up to 3 services.');
      return;
    }
    const next = selected
      ? comparisonIds.filter((id) => id !== serviceId)
      : [...comparisonIds, serviceId];
    setComparisonIds(next);
    setComparisonSelection(paramsKey, next);
    setComparisonMessage('');
  };

  const openComparison = () => {
    if (comparisonIds.length < 2) {
      setComparisonMessage('Choose at least 2 services to compare.');
      return;
    }
    router.push({ pathname: '/compare-services', params: { context: paramsKey } });
  };

  const header = (
    <View>
      <View style={styles.searchRow}>
        <Pressable accessibilityLabel="Back to search" hitSlop={10} onPress={() => router.back()}>
          <MaterialIcons color={colors.text} name="arrow-back" size={25} />
        </Pressable>
        <View style={styles.searchInputRow}>
          <MaterialIcons color={colors.primary} name="search" size={21} />
          <TextInput
            accessibilityLabel="Update service search"
            onChangeText={setQueryInput}
            onSubmitEditing={submitQuery}
            placeholder="Search services"
            placeholderTextColor={colors.muted}
            returnKeyType="search"
            style={styles.searchInput}
            value={queryInput}
          />
          {queryInput ? (
            <Pressable accessibilityLabel="Clear search" hitSlop={8} onPress={() => setQueryInput('')}>
              <MaterialIcons color={colors.muted} name="close" size={20} />
            </Pressable>
          ) : null}
        </View>
        <Pressable accessibilityLabel="Submit search" onPress={submitQuery} style={styles.searchSubmit}>
          <MaterialIcons color={colors.white} name="arrow-forward" size={21} />
        </Pressable>
      </View>

      <View style={styles.summaryRow}>
        <View style={styles.summaryCopy}>
          <Text style={styles.eyebrow}>LOCAL SERVICE DISCOVERY</Text>
          <Text style={styles.title}>{params.q ? `Results for “${params.q}”` : 'Available services'}</Text>
          {params.location ? <Text style={styles.location}>Near {params.location}</Text> : null}
        </View>
        {status === 'success' && pagination ? (
          <Text style={styles.total}>{pagination.total} found</Text>
        ) : null}
      </View>

      <View style={styles.controlsRow}>
        <Pressable onPress={() => setFilterOpen(true)} style={styles.filterButton}>
          <MaterialIcons color={colors.primary} name="tune" size={19} />
          <Text style={styles.filterButtonText}>Filters{filterCount ? ` (${filterCount})` : ''}</Text>
        </Pressable>
        {result?.source === 'ai' ? (
          <View style={styles.aiStatus}>
            <MaterialIcons color={colors.accent} name="auto-awesome" size={16} />
            <Text style={styles.aiStatusText}>AI ranked</Text>
          </View>
        ) : null}
      </View>

      {results.length ? (
        <View style={styles.comparisonRow}>
          <Text style={styles.comparisonCount}>{comparisonIds.length}/3 selected</Text>
          <Pressable onPress={openComparison} style={styles.comparisonButton}>
            <MaterialIcons color={colors.white} name="compare-arrows" size={18} />
            <Text style={styles.comparisonButtonText}>Compare services</Text>
          </Pressable>
        </View>
      ) : null}
      {comparisonMessage ? <Text accessibilityLiveRegion="polite" style={styles.comparisonMessage}>{comparisonMessage}</Text> : null}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.sortScroller}>
        <View style={styles.sortRow}>
          {sortOptions.map((option) => {
            const disabled = option.value === 'distance_asc' && (!params.lat || !params.lng);
            const selected = selectedSort === option.value;
            return (
              <Pressable
                disabled={disabled}
                key={option.value}
                onPress={() => changeSort(option.value)}
                style={[styles.sortChip, selected && styles.sortChipSelected, disabled && styles.sortChipDisabled]}>
                <Text style={[styles.sortChipText, selected && styles.sortChipTextSelected]}>{option.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>

      {aiResponse?.needsClarification ? (
        <View style={styles.clarification}>
          <View style={styles.clarificationTitleRow}>
            <MaterialIcons color={colors.accent} name="help-outline" size={23} />
            <Text style={styles.clarificationTitle}>{aiResponse.clarificationQuestion}</Text>
          </View>
          <Text style={styles.clarificationMessage}>{aiResponse.message}</Text>
          <View style={styles.suggestionList}>
            {aiResponse.suggestedQueries.map((suggestion) => (
              <Pressable
                key={suggestion.label}
                onPress={() => navigateWith({ ...params, q: suggestion.query, categoryId: undefined, page: '1' })}
                style={styles.suggestionButton}>
                <Text style={styles.suggestionText}>{suggestion.label}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );

  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <FlatList
        contentContainerStyle={[styles.listContent, { paddingBottom: tabBarHeight + spacing.lg }]}
        data={status === 'success' ? results : []}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(item) => item.serviceId}
        ListHeaderComponent={header}
        ListEmptyComponent={
          status === 'loading' ? (
            <View style={styles.stateCard}>
              <ActivityIndicator color={colors.primary} size="large" />
              <Text style={styles.stateTitle}>Searching services…</Text>
            </View>
          ) : status === 'error' ? (
            <View style={styles.stateCard}>
              <MaterialIcons color={colors.error} name="error-outline" size={36} />
              <Text style={styles.stateTitle}>Search unavailable</Text>
              <Text style={styles.stateCopy}>{errorMessage}</Text>
              <Pressable onPress={() => setRetryCount((count) => count + 1)} style={styles.retryButton}>
                <Text style={styles.retryText}>Retry</Text>
              </Pressable>
            </View>
          ) : aiResponse?.needsClarification ? null : (
            <View style={styles.stateCard}>
              <MaterialIcons color={colors.primary} name="search-off" size={36} />
              <Text style={styles.stateTitle}>No services found</Text>
              <Text style={styles.stateCopy}>Try changing your search or removing some filters.</Text>
              <Pressable onPress={() => setFilterOpen(true)} style={styles.retryButton}>
                <Text style={styles.retryText}>Change filters</Text>
              </Pressable>
            </View>
          )
        }
        ListFooterComponent={
          status === 'success' && pagination && pagination.totalPages > 1 ? (
            <View style={styles.pagination}>
              <Pressable
                disabled={pagination.page <= 1}
                onPress={() => navigateWith({ ...params, page: String(pagination.page - 1) })}
                style={[styles.pageButton, pagination.page <= 1 && styles.pageButtonDisabled]}>
                <Text style={styles.pageButtonText}>Previous</Text>
              </Pressable>
              <Text style={styles.pageLabel}>Page {pagination.page} of {pagination.totalPages}</Text>
              <Pressable
                disabled={pagination.page >= pagination.totalPages}
                onPress={() => navigateWith({ ...params, page: String(pagination.page + 1) })}
                style={[styles.pageButton, pagination.page >= pagination.totalPages && styles.pageButtonDisabled]}>
                <Text style={styles.pageButtonText}>Next</Text>
              </Pressable>
            </View>
          ) : null
        }
        onRefresh={refresh}
        refreshing={refreshing}
        renderItem={({ item }) => (
          <SearchResultCard
            compareDisabled={comparisonIds.length >= 3}
            compared={comparisonIds.includes(item.serviceId)}
            onPress={() => router.push({
              pathname: '/provider-service',
              params: { providerId: item.providerId, serviceId: item.serviceId },
            })}
            onToggleCompare={() => toggleComparison(item.serviceId)}
            result={item}
            source={result?.source ?? 'database'}
          />
        )}
        showsVerticalScrollIndicator={false}
      />

      <SearchFiltersModal
        categories={categories}
        onApply={(nextParams) => {
          setFilterOpen(false);
          navigateWith(nextParams);
        }}
        onClose={() => setFilterOpen(false)}
        params={params}
        visible={filterOpen}
      />
    </SafeAreaView>
  );
}
