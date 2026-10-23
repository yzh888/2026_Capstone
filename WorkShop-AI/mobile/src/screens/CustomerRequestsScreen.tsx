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

import { useAuth } from '@/src/context/AuthContext';
import { ApiError } from '@/src/api/client';
import { marketplaceApi } from '@/src/api/marketplace';
import { searchApi } from '@/src/api/search';
import { serviceRequestsApi } from '@/src/api/serviceRequests';
import { customerRequestsStyles as styles } from '@/src/styles';
import { colors, spacing } from '@/src/theme';
import type { Pagination } from '@/src/types/search';
import type {
  Location,
  ServiceRequest,
  ServiceRequestStatus,
} from '@/src/types/serviceRequests';
import { deviceTimezone } from '@/src/utils/timezone';

interface CustomerRequestsScreenProps {
  bottomContentInset?: number;
  header?: ReactNode;
}

const PAGE_SIZE = 10;
const DEVICE_TIMEZONE = deviceTimezone();
type VisibleRequestStatus = 'open' | 'quoted' | 'closed';
const VISIBLE_REQUEST_STATUSES = new Set<ServiceRequestStatus>([
  'open',
  'quoted',
  'closed',
]);
const STATUS_FILTERS: { label: string; value?: VisibleRequestStatus }[] = [
  { label: 'All' },
  { label: 'Open', value: 'open' },
  { label: 'Quoted', value: 'quoted' },
  { label: 'Closed', value: 'closed' },
];

function visibleRequests(requests: ServiceRequest[]) {
  return requests.filter((request) => VISIBLE_REQUEST_STATUSES.has(request.status));
}

function formatBudget(request: ServiceRequest) {
  const format = (amountMinor: number) => {
    try {
      return new Intl.NumberFormat('en-AU', {
        style: 'currency',
        currency: request.currency,
      }).format(amountMinor / 100);
    } catch {
      return `${request.currency} ${(amountMinor / 100).toFixed(2)}`;
    }
  };

  if (request.budgetMinMinor == null && request.budgetMaxMinor == null) {
    return 'Not specified';
  }
  if (request.budgetMinMinor != null && request.budgetMaxMinor != null) {
    return `${format(request.budgetMinMinor)} – ${format(request.budgetMaxMinor)}`;
  }
  if (request.budgetMinMinor != null) return `From ${format(request.budgetMinMinor)}`;
  return `Up to ${format(request.budgetMaxMinor!)}`;
}

function formatSchedule(request: ServiceRequest) {
  if (!request.preferredStartAt) return 'Flexible';
  const start = new Date(request.preferredStartAt);
  const date = start.toLocaleDateString('en-AU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const startTime = start.toLocaleTimeString('en-AU', {
    hour: '2-digit',
    minute: '2-digit',
  });
  if (!request.preferredEndAt) return `${date}, ${startTime}`;
  const endTime = new Date(request.preferredEndAt).toLocaleTimeString('en-AU', {
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${date}, ${startTime}–${endTime}`;
}

function formatLocation(location?: Location) {
  if (!location) return 'Location unavailable';
  return [location.address, location.district, location.city].filter(Boolean).join(', ');
}

function statusTone(status: ServiceRequestStatus) {
  if (status === 'booked') return styles.statusBooked;
  if (status === 'cancelled' || status === 'closed') return styles.statusClosed;
  if (status === 'quoted') return styles.statusQuoted;
  if (status === 'matched') return styles.statusMatched;
  if (status === 'draft') return styles.statusDraft;
  return styles.statusOpen;
}

export function RequestCard({
  actionLabel = 'View request',
  categoryName,
  location,
  onPress,
  request,
}: {
  actionLabel?: string;
  categoryName: string;
  location?: Location;
  onPress?: () => void;
  request: ServiceRequest;
}) {
  return (
    <Pressable
      accessibilityLabel={`View request ${request.rawQuery}`}
      accessibilityRole="button"
      onPress={
        onPress ??
        (() =>
          router.push({
            pathname: '/request-detail',
            params: { requestId: request.id },
          }))
      }
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}>
      <View style={styles.cardTopRow}>
        <View style={styles.cardHeading}>
          <Text style={styles.cardCategory}>{categoryName}</Text>
          <Text numberOfLines={2} style={styles.cardTitle}>
            {request.rawQuery}
          </Text>
        </View>
        <View style={styles.statusColumn}>
          <View style={[styles.statusBadge, statusTone(request.status)]}>
            <Text style={styles.statusText}>{request.status}</Text>
          </View>
          {request.providerResponseStatus !== 'pending' ? (
            <View
              style={[
                styles.statusBadge,
                request.providerResponseStatus === 'declined'
                  ? styles.statusClosed
                  : styles.statusQuoted,
              ]}>
              <Text style={styles.statusText}>
                {request.providerResponseStatus === 'declined'
                  ? 'Declined'
                  : 'Information requested'}
              </Text>
            </View>
          ) : null}
        </View>
      </View>

      <View style={styles.cardFacts}>
        <View style={styles.factRow}>
          <MaterialIcons color={colors.muted} name="location-on" size={18} />
          <View style={styles.factCopy}>
            <Text style={styles.factLabel}>Location</Text>
            <Text numberOfLines={2} style={styles.factValue}>
              {formatLocation(location)}
            </Text>
          </View>
        </View>
        <View style={styles.factRow}>
          <MaterialIcons color={colors.muted} name="schedule" size={18} />
          <View style={styles.factCopy}>
            <Text style={styles.factLabel}>Preferred time · {DEVICE_TIMEZONE}</Text>
            <Text style={styles.factValue}>{formatSchedule(request)}</Text>
          </View>
        </View>
        <View style={styles.factRow}>
          <MaterialIcons color={colors.muted} name="payments" size={18} />
          <View style={styles.factCopy}>
            <Text style={styles.factLabel}>Budget</Text>
            <Text style={styles.factValue}>{formatBudget(request)}</Text>
          </View>
        </View>
        <View style={styles.factRow}>
          <MaterialIcons color={colors.muted} name="priority-high" size={18} />
          <View style={styles.factCopy}>
            <Text style={styles.factLabel}>Urgency</Text>
            <Text style={styles.factValue}>
              {request.urgency.charAt(0).toUpperCase() + request.urgency.slice(1)}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.cardFooter}>
        <Text style={styles.createdText}>
          Created {new Date(request.createdAt).toLocaleDateString('en-AU')}
        </Text>
        <View style={styles.viewAction}>
          <Text style={styles.viewActionText}>{actionLabel}</Text>
          <MaterialIcons color={colors.primary} name="arrow-forward" size={18} />
        </View>
      </View>
    </Pressable>
  );
}

export default function CustomerRequestsScreen(props: CustomerRequestsScreenProps) {
  const { user } = useAuth();
  return user ? <CustomerRequestList key={user.id} {...props} /> : null;
}
function CustomerRequestList({
  bottomContentInset = 0,
  header,
}: CustomerRequestsScreenProps) {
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
          searchApi.categories(signal),
          marketplaceApi.locations(signal),
        ]);
        if (signal?.aborted) return;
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
            : 'Unable to load your service requests.',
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
      // The existing page remains usable; the user can retry by scrolling again.
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [pagination, statusFilter]);

  const listContentStyle = useMemo(
    () => [styles.listContent, { paddingBottom: bottomContentInset + spacing.xl }],
    [bottomContentInset],
  );

  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      {header ?? (
        <View style={styles.header}>
          <View>
            <Text style={styles.eyebrow}>QUOTE JOURNEY</Text>
            <Text style={styles.title}>My requests</Text>
            <Text style={styles.subtitle}>Track the service requests you have submitted.</Text>
          </View>
          <Pressable
            accessibilityLabel="Find a service"
            accessibilityRole="button"
            onPress={() => router.push('/search')}
            style={styles.findButton}>
            <MaterialIcons color={colors.primary} name="add" size={22} />
          </Pressable>
        </View>
      )}

      <ScrollView
        contentContainerStyle={styles.filterContent}
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filterScroll}>
        {STATUS_FILTERS.map((filter) => {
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
          <Text style={styles.stateTitle}>Loading your requests…</Text>
        </View>
      ) : screenStatus === 'error' ? (
        <View style={styles.centerState}>
          <MaterialIcons color={colors.error} name="error-outline" size={43} />
          <Text style={styles.stateTitle}>We couldn&apos;t load your requests</Text>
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
                <MaterialIcons color={colors.primary} name="description" size={34} />
              </View>
              <Text style={styles.stateTitle}>{statusFilter ? 'No requests match this status' : pagination?.total === 0 ? 'No service requests in this view' : 'No requests on this page'}</Text>
              <Text style={styles.stateCopy}>{statusFilter ? 'Choose another status to see your requests.' : pagination?.total === 0 ? 'Find a service and request a quote, or view Bookings for booked requests.' : 'Refresh the list to see your requests.'}</Text>
              {!statusFilter && <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/search')}
                style={styles.emptyButton}>
                <Text style={styles.emptyButtonText}>Find services</Text>
              </Pressable>}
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
              categoryName={
                item.categoryId
                  ? categories.get(item.categoryId) ?? 'Service request'
                  : 'Service request'
              }
              location={locations.get(item.locationId)}
              request={item}
            />
          )}
          showsVerticalScrollIndicator={false}
        />
      )}
    </SafeAreaView>
  );
}
