import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useFocusEffect } from '@react-navigation/native';
import { router } from 'expo-router';
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ApiError } from '@/src/api/client';
import { marketplaceApi } from '@/src/api/marketplace';
import { serviceRequestsApi } from '@/src/api/serviceRequests';
import { RequestCard } from '@/src/screens/CustomerRequestsScreen';
import { customerRequestsStyles as styles } from '@/src/styles';
import { colors, spacing } from '@/src/theme';
import type { Pagination } from '@/src/types/search';
import type { Location, ServiceRequest } from '@/src/types/serviceRequests';

const PAGE_SIZE = 10;
const VISIBLE_REQUEST_STATUSES = new Set<ServiceRequest['status']>([
  'open',
  'quoted',
  'closed',
]);
type VisibleRequestStatus = 'open' | 'quoted' | 'closed';
const REQUEST_STATUS_FILTERS: { label: string; value?: VisibleRequestStatus }[] = [
  { label: 'All' },
  { label: 'Open', value: 'open' },
  { label: 'Quoted', value: 'quoted' },
  { label: 'Closed', value: 'closed' },
];

function visibleRequests(requests: ServiceRequest[]) {
  return requests.filter((request) => VISIBLE_REQUEST_STATUSES.has(request.status));
}

interface ProviderRequestsScreenProps {
  header?: ReactNode;
}

export default function ProviderRequestsScreen({ header }: ProviderRequestsScreenProps) {
  const tabBarHeight = useBottomTabBarHeight();
  const [requests, setRequests] = useState<ServiceRequest[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [categories, setCategories] = useState(new Map<string, string>());
  const [locations, setLocations] = useState(new Map<string, Location>());
  const [statusFilter, setStatusFilter] = useState<VisibleRequestStatus | undefined>();
  const [screenStatus, setScreenStatus] =
    useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadingMoreRef = useRef(false);

  const loadFirstPage = useCallback(
    async (signal?: AbortSignal, background = false) => {
      if (!background) setScreenStatus('loading');
      setErrorMessage('');

      try {
        const [requestResponse, categoryResponse, locationResponse] = await Promise.all([
          serviceRequestsApi.list({
            page: 1,
            limit: PAGE_SIZE,
            status: statusFilter,
            excludeStatus: 'booked',
            signal,
          }),
          marketplaceApi.categories(signal),
          marketplaceApi.locations(signal),
        ]);

        setRequests(visibleRequests(requestResponse.serviceRequests));
        setPagination(requestResponse.pagination);
        setCategories(
          new Map(categoryResponse.categories.map((category) => [category.id, category.name])),
        );
        setLocations(
          new Map(locationResponse.locations.map((location) => [location.id, location])),
        );
        setScreenStatus('ready');
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return;
        setErrorMessage(
          error instanceof ApiError
            ? error.message
            : 'Unable to load requests sent to your provider profile.',
        );
        setScreenStatus('error');
      }
    },
    [statusFilter],
  );

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      void loadFirstPage(controller.signal);
      return () => controller.abort();
    }, [loadFirstPage]),
  );

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await loadFirstPage(undefined, true);
    setRefreshing(false);
  }, [loadFirstPage]);

  const loadMore = useCallback(async () => {
    if (
      loadingMoreRef.current ||
      !pagination ||
      pagination.page >= pagination.totalPages
    ) {
      return;
    }

    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const response = await serviceRequestsApi.list({
        page: pagination.page + 1,
        limit: PAGE_SIZE,
        status: statusFilter,
        excludeStatus: 'booked',
      });
      setRequests((current) => [
        ...current,
        ...visibleRequests(response.serviceRequests).filter(
          (nextRequest) => !current.some((item) => item.id === nextRequest.id),
        ),
      ]);
      setPagination(response.pagination);
    } catch {
      // Keep the current page available; another scroll or refresh can retry.
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [pagination, statusFilter]);

  const listContentStyle = useMemo(
    () => [styles.listContent, { paddingBottom: tabBarHeight + spacing.xl }],
    [tabBarHeight],
  );

  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      {header ?? (
        <View style={styles.header}>
          <View>
            <Text style={styles.eyebrow}>PROVIDER WORKSPACE</Text>
            <Text style={styles.title}>Requests</Text>
            <Text style={styles.subtitle}>Requests sent to your provider profile.</Text>
          </View>
        </View>
      )}

      <ScrollView
        contentContainerStyle={styles.filterContent}
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filterScroll}>
        {REQUEST_STATUS_FILTERS.map((filter) => {
          const selected = statusFilter === filter.value;
          return (
            <Pressable
              accessibilityRole="button"
              key={filter.label}
              onPress={() => setStatusFilter(filter.value)}
              style={[styles.filterChip, selected && styles.filterChipSelected]}>
              <Text
                style={[
                  styles.filterChipText,
                  selected && styles.filterChipTextSelected,
                ]}>
                {filter.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {screenStatus === 'loading' ? (
        <View style={styles.centerState}>
          <ActivityIndicator color={colors.primary} size="large" />
          <Text style={styles.stateTitle}>Loading assigned requests…</Text>
        </View>
      ) : screenStatus === 'error' ? (
        <View style={styles.centerState}>
          <MaterialIcons color={colors.error} name="error-outline" size={43} />
          <Text style={styles.stateTitle}>We couldn&apos;t load requests</Text>
          <Text style={styles.stateCopy}>{errorMessage}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => void loadFirstPage()}
            style={styles.retryButton}>
            <Text style={styles.retryButtonText}>Try again</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          contentContainerStyle={listContentStyle}
          data={requests}
          keyExtractor={(request) => request.id}
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <View style={styles.emptyIcon}>
                <MaterialIcons color={colors.primary} name="inbox" size={34} />
              </View>
              <Text style={styles.stateTitle}>
                {statusFilter ? 'No requests match this status' : 'No assigned requests'}
              </Text>
              <Text style={styles.stateCopy}>
                {statusFilter
                  ? 'Choose another status to see your requests.'
                  : 'Requests sent directly to your provider profile will appear here.'}
              </Text>
            </View>
          }
          ListFooterComponent={
            loadingMore ? (
              <ActivityIndicator color={colors.primary} style={styles.footerLoader} />
            ) : null
          }
          onEndReached={loadMore}
          onEndReachedThreshold={0.35}
          refreshControl={
            <RefreshControl
              colors={[colors.primary]}
              onRefresh={refresh}
              refreshing={refreshing}
              tintColor={colors.primary}
            />
          }
          renderItem={({ item }) => (
            <RequestCard
              actionLabel="View request"
              categoryName={
                item.categoryId
                  ? categories.get(item.categoryId) ?? 'Service request'
                  : 'Service request'
              }
              location={locations.get(item.locationId)}
              onPress={() =>
                router.push({
                  pathname: '/(provider)/requests/[requestId]',
                  params: { requestId: item.id },
                })
              }
              request={item}
            />
          )}
          showsVerticalScrollIndicator={false}
        />
      )}
    </SafeAreaView>
  );
}
