import { customerSearchResultsStyles as styles } from '@/src/styles';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiError } from '@/src/api/client';
import { searchApi, type SearchLoadResult } from '@/src/api/search';
import { SearchFiltersModal } from '@/src/components/search/SearchFiltersModal';
import { ComparisonSelectionPanel, FloatingComparisonEntry } from '@/src/components/search/ComparisonSelectionPanel';
import { SearchResultCard } from '@/src/components/search/SearchResultCard';
import { colors, spacing } from '@/src/theme';
import { userMessageText, type UserMessage } from '@/src/utils/errors';
import { formatNumber } from '@/src/utils/format';
import { SORT_OPTIONS, upperText } from '@/src/utils/searchText';
import {
  subscribeComparison,
  selectedComparisonServices,
  cacheSearchResult,
  cachedSearchResult,
  comparisonSelectionIds,
  setComparisonSelection,
} from '@/src/utils/searchComparison';
import { rememberSearchConditions } from '@/src/utils/searchNavigation';
import { cleanSearchValues, queryFromSearchValues, routeSearchParams } from '@/src/utils/plainSearch';
import type {
  Category,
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

function loadErrorMessage(error: unknown, fallbackKey: string): UserMessage {
  return error instanceof ApiError ? { error } : { key: fallbackKey };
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
  const { t } = useTranslation();
  const rawParams = useLocalSearchParams() as Record<string, string | string[] | undefined>;
  const tabBarHeight = useBottomTabBarHeight();
  const insets = useSafeAreaInsets();
  // The tab bar floats above the safe area; its reported height includes its own inset.
  const navigationClearance = tabBarHeight + Math.max(insets.bottom, spacing.sm);
  const [floatingHeight, setFloatingHeight] = useState(68);
  const [showFloatingComparison, setShowFloatingComparison] = useState(false);
  const comparisonPosition = useRef<{ panelY: number | null; buttonBottom: number | null; scrollY: number }>({ panelY: null, buttonBottom: null, scrollY: 0 });
  const params = routeSearchParams(rawParams);
  const paramsKey = paramKeys.map(key => `${key}:${params[key] ?? ''}`).join('|');
  const query = useMemo(() => queryFromSearchValues(params), [paramsKey]);
  useEffect(() => rememberSearchConditions(params), [paramsKey]);
  const requestVersion = useRef(0);
  const refreshController = useRef<AbortController | null>(null);

  const [queryInput, setQueryInput] = useState(params.q ?? '');
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoriesStatus, setCategoriesStatus] = useState<'loading' | 'success' | 'error'>('loading');
  const [result, setResult] = useState<SearchLoadResult | null>(() => cachedSearchResult(paramsKey));
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState<UserMessage | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [comparisonIds, setComparisonIds] = useState<string[]>(() => comparisonSelectionIds(paramsKey));
  useEffect(() => subscribeComparison(() => setComparisonIds(comparisonSelectionIds())), []);
  // Translation key of the comparison hint, or '' when there is none.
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
    const version = ++requestVersion.current;
    const controller = new AbortController();
    setRefreshing(false);
    const cached = retryCount === 0 ? cachedSearchResult(paramsKey) : null;
    if (cached) { setResult(cached); setStatus('success'); }
    else {
      setResult(null); setStatus('loading'); setErrorMessage(null);
      searchApi.search(query, controller.signal).then(response => {
        if (version !== requestVersion.current || controller.signal.aborted) return;
        const nextResult: SearchLoadResult = { response, source: 'database' };
        cacheSearchResult(paramsKey, nextResult); setResult(nextResult); setStatus('success');
      }).catch(error => {
        if (version !== requestVersion.current || controller.signal.aborted) return;
        setErrorMessage(loadErrorMessage(error, 'search.mobile.results.loadFailed')); setStatus('error');
      });
    }
    return () => { ++requestVersion.current; controller.abort(); refreshController.current?.abort(); };
  }, [paramsKey, query, retryCount]);

  const navigateWith = (next: SearchRouteParams) => {
    router.replace({ pathname: '/search-results', params: { ...Object.fromEntries(paramKeys.map(key => [key, ''])), ...cleanSearchValues(next) } });
  };
  const backToSearch = () => {
    router.navigate({ pathname: '/search', params: { ...Object.fromEntries(paramKeys.map(key => [key, ''])), ...params } });
  };
  const refresh = useCallback(async () => {
    const version = ++requestVersion.current;
    refreshController.current?.abort();
    const controller = new AbortController(); refreshController.current = controller;
    setRefreshing(true);
    try {
      const response = await searchApi.search(query, controller.signal);
      if (version !== requestVersion.current || controller.signal.aborted) return;
      const nextResult: SearchLoadResult = { response, source: 'database' };
      cacheSearchResult(paramsKey, nextResult); setResult(nextResult); setStatus('success'); setErrorMessage(null);
    } catch (error) {
      if (version === requestVersion.current && !controller.signal.aborted) {
        setErrorMessage(loadErrorMessage(error, 'search.mobile.results.refreshFailed')); setStatus('error');
      }
    } finally { if (version === requestVersion.current) setRefreshing(false); }
  }, [paramsKey, query]);

  const submitQuery = () => {
    navigateWith({
      ...params,
      q: queryInput.trim() || undefined,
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
  const filterCount = activeFilterCount(params);
  const selectedSort = query.sort ?? 'newest';

  const toggleComparison = (serviceId: string) => {
    const selected = comparisonIds.includes(serviceId);
    if (!selected && comparisonIds.length >= 3) {
      setComparisonMessage('search.results.compareLimit');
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
      setComparisonMessage('search.results.compareMinimum');
      return;
    }
    router.push({ pathname: '/compare-services', params: { context: paramsKey } });
  };

  const updateComparisonVisibility = useCallback(() => {
    const { panelY, buttonBottom, scrollY } = comparisonPosition.current;
    // A partially visible inline button still owns the action. Only float after it leaves the top.
    setShowFloatingComparison(comparisonIds.length >= 2 && panelY !== null && buttonBottom !== null
      && scrollY >= spacing.md + panelY + buttonBottom);
  }, [comparisonIds.length]);

  useEffect(() => {
    updateComparisonVisibility();
  }, [updateComparisonVisibility]);

  const header = (
    <View>
      <View style={styles.searchRow}>
        <Pressable accessibilityLabel={t('search.mobile.results.backToSearch')} hitSlop={10} onPress={backToSearch}>
          <MaterialIcons color={colors.text} name="arrow-back" size={25} />
        </Pressable>
        <View style={styles.searchInputRow}>
          <MaterialIcons color={colors.primary} name="search" size={21} />
          <TextInput
            accessibilityLabel={t('search.results.toolbarLabel')}
            onChangeText={setQueryInput}
            onSubmitEditing={submitQuery}
            placeholder={t('search.results.queryPlaceholder')}
            placeholderTextColor={colors.muted}
            returnKeyType="search"
            style={styles.searchInput}
            value={queryInput}
            maxLength={200}
          />
          {queryInput ? (
            <Pressable accessibilityLabel={t('search.mobile.clearSearch')} hitSlop={8} onPress={() => setQueryInput('')}>
              <MaterialIcons color={colors.muted} name="close" size={20} />
            </Pressable>
          ) : null}
        </View>
        <Pressable accessibilityLabel={t('search.mobile.results.submitSearch')} onPress={submitQuery} style={styles.searchSubmit}>
          <Text style={styles.searchSubmitText}>{t('search.mobile.results.submitSearch')}</Text>
        </Pressable>
      </View>

      <View style={styles.summaryRow}>
        <View style={styles.summaryCopy}>
          <Text style={styles.eyebrow}>{upperText(t('search.results.eyebrow'))}</Text>
          <Text style={styles.title}>{params.q ? t('search.results.resultsFor', { query: params.q }) : t('search.results.availableServices')}</Text>
          {params.location ? <Text style={styles.location}>{t('search.mobile.results.near', { location: params.location })}</Text> : null}
        </View>
        {status === 'success' && pagination ? (
          <Text style={styles.total}>{t('search.mobile.results.found', { count: pagination.total, total: formatNumber(pagination.total) })}</Text>
        ) : null}
      </View>

      <View style={styles.controlsRow}>
        <Pressable onPress={() => setFilterOpen(true)} style={styles.filterButton}>
          <MaterialIcons color={colors.primary} name="tune" size={19} />
          <Text style={styles.filterButtonText}>
            {filterCount ? t('search.mobile.results.filtersCount', { count: filterCount }) : t('search.filters.title')}
          </Text>
        </Pressable>
      </View>

      {comparisonMessage ? <Text accessibilityLiveRegion="polite" style={styles.comparisonMessage}>{t(comparisonMessage)}</Text> : null}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.sortScroller}>
        <View style={styles.sortRow}>
          {SORT_OPTIONS.map((option) => {
            const disabled = option.value === 'distance_asc' && (!params.lat || !params.lng);
            const selected = selectedSort === option.value;
            return (
              <Pressable
                disabled={disabled}
                key={option.value}
                onPress={() => changeSort(option.value)}
                style={[styles.sortChip, selected && styles.sortChipSelected, disabled && styles.sortChipDisabled]}>
                <Text style={[styles.sortChipText, selected && styles.sortChipTextSelected]}>{t(option.labelKey)}</Text>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>

      <ComparisonSelectionPanel
        services={selectedComparisonServices()}
        onClear={() => setComparisonSelection(paramsKey, [])}
        onRemove={id => setComparisonSelection(paramsKey, comparisonIds.filter(selectedId => selectedId !== id))}
        onStart={openComparison}
        onLayout={event => {
          comparisonPosition.current.panelY = event.nativeEvent.layout.y;
          updateComparisonVisibility();
        }}
        onButtonLayout={event => {
          const { y, height } = event.nativeEvent.layout;
          comparisonPosition.current.buttonBottom = y + height;
          updateComparisonVisibility();
        }}
      />
    </View>
  );

  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <FlatList
        testID="search-results-list"
        contentContainerStyle={[styles.listContent, { paddingBottom: navigationClearance + spacing.lg + (comparisonIds.length >= 2 ? floatingHeight + spacing.sm : 0) }]}
        data={status === 'success' ? results : []}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={32}
        onScroll={event => {
          comparisonPosition.current.scrollY = event.nativeEvent.contentOffset.y;
          updateComparisonVisibility();
        }}
        keyExtractor={(item) => item.serviceId}
        ListHeaderComponent={header}
        ListEmptyComponent={
          status === 'loading' ? (
            <View style={styles.stateCard}>
              <ActivityIndicator color={colors.primary} size="large" />
              <Text style={styles.stateTitle}>{t('search.mobile.results.searching')}</Text>
            </View>
          ) : status === 'error' ? (
            <View style={styles.stateCard}>
              <MaterialIcons color={colors.error} name="error-outline" size={36} />
              <Text style={styles.stateTitle}>{t('search.mobile.results.unavailable')}</Text>
              <Text style={styles.stateCopy}>{errorMessage ? userMessageText(errorMessage) : ''}</Text>
              <Pressable onPress={() => setRetryCount((count) => count + 1)} style={styles.retryButton}>
                <Text style={styles.retryText}>{t('search.states.retry')}</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.stateCard}>
              <MaterialIcons color={colors.primary} name="search-off" size={36} />
              <Text style={styles.stateTitle}>{t('search.mobile.results.emptyTitle')}</Text>
              <Text style={styles.stateCopy}>{t('search.mobile.results.emptyBody')}</Text>
              <Pressable onPress={() => setFilterOpen(true)} style={styles.retryButton}>
                <Text style={styles.retryText}>{t('search.mobile.results.changeFilters')}</Text>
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
                <Text style={styles.pageButtonText}>{t('search.mobile.results.previous')}</Text>
              </Pressable>
              <Text style={styles.pageLabel}>
                {t('search.mobile.results.pageOf', { page: pagination.page, total: pagination.totalPages })}
              </Text>
              <Pressable
                disabled={pagination.page >= pagination.totalPages}
                onPress={() => navigateWith({ ...params, page: String(pagination.page + 1) })}
                style={[styles.pageButton, pagination.page >= pagination.totalPages && styles.pageButtonDisabled]}>
                <Text style={styles.pageButtonText}>{t('search.mobile.results.next')}</Text>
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
              params: {
                providerId: item.providerId,
                serviceId: item.serviceId,
                fromSearchResults: '1',
                searchReturnParams: JSON.stringify(cleanSearchValues(params)),
              },
            })}
            onToggleCompare={() => toggleComparison(item.serviceId)}
            result={item}
          />
        )}
        showsVerticalScrollIndicator={false}
      />

      {showFloatingComparison ? <FloatingComparisonEntry
        count={comparisonIds.length}
        onStart={openComparison}
        bottom={navigationClearance + spacing.sm}
        onLayout={event => setFloatingHeight(event.nativeEvent.layout.height)}
      /> : null}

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
