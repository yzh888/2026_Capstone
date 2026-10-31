import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useFocusEffect } from '@react-navigation/native';
import { router } from 'expo-router';
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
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
import { requestLabelStyles } from '@/src/components/requests/RequestDetailsSections';
import i18n, { formatLocale } from '@/src/i18n';
import { customerRequestsStyles as styles } from '@/src/styles';
import { colors, spacing } from '@/src/theme';
import type { Pagination } from '@/src/types/search';
import type {
  Location,
  ServiceRequest,
  ServiceRequestStatus,
} from '@/src/types/serviceRequests';
import { userMessageText, type UserMessage } from '@/src/utils/errors';
import { formatDate, formatTime } from '@/src/utils/format';
import {
  formatBudget,
  providerResponseStatusLabel,
  requestStatusLabel,
  urgencyLabel,
} from '@/src/utils/requestLabels';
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
// The value is sent to the API; only the label is translated.
const STATUS_FILTERS: { id: string; value?: VisibleRequestStatus }[] = [
  { id: 'all' },
  { id: 'open', value: 'open' },
  { id: 'quoted', value: 'quoted' },
  { id: 'closed', value: 'closed' },
];

function visibleRequests(requests: ServiceRequest[]) {
  return requests.filter((request) => VISIBLE_REQUEST_STATUSES.has(request.status));
}

function formatSchedule(request: ServiceRequest) {
  if (!request.preferredStartAt) return i18n.t('requests.shared.flexible');
  const start = new Date(request.preferredStartAt);
  const timeOptions = { hour: '2-digit', minute: '2-digit' } as const;
  const date = formatDate(start);
  const startTime = formatTime(start, timeOptions);
  if (!request.preferredEndAt) return `${date}, ${startTime}`;
  const endTime = formatTime(request.preferredEndAt, timeOptions);
  return `${date}, ${startTime}–${endTime}`;
}

function formatLocation(location?: Location) {
  if (!location) return i18n.t('requests.shared.locationUnavailable');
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
  actionLabel,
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
  const { t } = useTranslation();
  return (
    <Pressable
      accessibilityLabel={t('requests.list.viewRequestLabel', { title: request.rawQuery })}
      accessibilityRole="button"
      onPress={
        onPress ??
        (() =>
          router.push({
            pathname: '/request-detail',
            params: {
              requestId: request.id,
              activityReturnTab: 'requests',
              fromNotifications: '',
              notificationsReturnTo: '',
              notificationsReturnTab: '',
            },
          }))
      }
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}>
      <View style={styles.cardTopRow}>
        <View style={styles.cardHeading}>
          <Text style={styles.cardCategory}>{categoryName.toLocaleUpperCase(formatLocale())}</Text>
          <Text numberOfLines={2} style={styles.cardTitle}>
            {request.rawQuery}
          </Text>
        </View>
        <View style={styles.statusColumn}>
          <View style={[styles.statusBadge, statusTone(request.status)]}>
            <Text style={[styles.statusText, requestLabelStyles.asWritten]}>
              {requestStatusLabel(request.status)}
            </Text>
          </View>
          {request.providerResponseStatus !== 'pending' ? (
            <View
              style={[
                styles.statusBadge,
                request.providerResponseStatus === 'declined'
                  ? styles.statusClosed
                  : styles.statusQuoted,
              ]}>
              <Text style={[styles.statusText, requestLabelStyles.asWritten]}>
                {providerResponseStatusLabel(request.providerResponseStatus)}
              </Text>
            </View>
          ) : null}
        </View>
      </View>

      <View style={styles.cardFacts}>
        <View style={styles.factRow}>
          <MaterialIcons color={colors.muted} name="location-on" size={18} />
          <View style={styles.factCopy}>
            <Text style={styles.factLabel}>{t('requests.shared.location').toLocaleUpperCase(formatLocale())}</Text>
            <Text numberOfLines={2} style={styles.factValue}>
              {formatLocation(location)}
            </Text>
          </View>
        </View>
        <View style={styles.factRow}>
          <MaterialIcons color={colors.muted} name="schedule" size={18} />
          <View style={styles.factCopy}>
            <Text style={styles.factLabel}>
              {t('requests.shared.preferredTimeZone', { timeZone: DEVICE_TIMEZONE }).toLocaleUpperCase(formatLocale())}
            </Text>
            <Text style={styles.factValue}>{formatSchedule(request)}</Text>
          </View>
        </View>
        <View style={styles.factRow}>
          <MaterialIcons color={colors.muted} name="payments" size={18} />
          <View style={styles.factCopy}>
            <Text style={styles.factLabel}>{t('requests.shared.budget').toLocaleUpperCase(formatLocale())}</Text>
            <Text style={styles.factValue}>{formatBudget(request)}</Text>
          </View>
        </View>
        <View style={styles.factRow}>
          <MaterialIcons color={colors.muted} name="priority-high" size={18} />
          <View style={styles.factCopy}>
            <Text style={styles.factLabel}>{t('requests.shared.urgency').toLocaleUpperCase(formatLocale())}</Text>
            <Text style={styles.factValue}>{urgencyLabel(request.urgency)}</Text>
          </View>
        </View>
      </View>

      <View style={styles.cardFooter}>
        <Text style={styles.createdText}>
          {t('requests.shared.created', { date: formatDate(request.createdAt) })}
        </Text>
        <View style={styles.viewAction}>
          <Text style={styles.viewActionText}>{actionLabel ?? t('requests.list.viewRequest')}</Text>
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
  const { t } = useTranslation();
  const [requests, setRequests] = useState<ServiceRequest[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [categories, setCategories] = useState(new Map<string, string>());
  const [locations, setLocations] = useState(new Map<string, Location>());
  const [statusFilter, setStatusFilter] = useState<VisibleRequestStatus | undefined>();
  const [screenStatus, setScreenStatus] =
    useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState<UserMessage | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadingMoreRef = useRef(false);

  const loadFirstPage = useCallback(
    async (signal?: AbortSignal, background = false) => {
      if (!background) setScreenStatus('loading');
      setErrorMessage(null);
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
          error instanceof ApiError ? { error } : { key: 'requests.list.loadFailed' },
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
            <Text style={styles.eyebrow}>
              {t('requests.list.eyebrow').toLocaleUpperCase(formatLocale())}
            </Text>
            <Text style={styles.title}>{t('requests.list.title')}</Text>
            <Text style={styles.subtitle}>{t('requests.list.subtitle')}</Text>
          </View>
          <Pressable
            accessibilityLabel={t('requests.customerList.findService')}
            accessibilityRole="button"
            onPress={() => router.push('/search')}
            style={styles.findButton}>
            <MaterialIcons color={colors.primary} name="add" size={22} />
          </Pressable>
        </View>
      )}

      <ScrollView
        accessibilityLabel={t('requests.list.filtersLabel')}
        contentContainerStyle={styles.filterContent}
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filterScroll}>
        {STATUS_FILTERS.map((filter) => {
          const selected = statusFilter === filter.value;
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected }}
              key={filter.id}
              onPress={() => setStatusFilter(filter.value)}
              style={[styles.filterChip, selected && styles.filterChipSelected]}>
              <Text
                style={[
                  styles.filterChipText,
                  selected && styles.filterChipTextSelected,
                ]}>
                {filter.value ? requestStatusLabel(filter.value) : t('requests.list.all')}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {screenStatus === 'loading' ? (
        <View style={styles.centerState}>
          <ActivityIndicator color={colors.primary} size="large" />
          <Text style={styles.stateTitle}>{t('requests.customerList.loading')}</Text>
        </View>
      ) : screenStatus === 'error' ? (
        <View style={styles.centerState}>
          <MaterialIcons color={colors.error} name="error-outline" size={43} />
          <Text style={styles.stateTitle}>{t('requests.customerList.loadError')}</Text>
          <Text style={styles.stateCopy}>{errorMessage ? userMessageText(errorMessage) : ''}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => void loadFirstPage()}
            style={styles.retryButton}>
            <Text style={styles.retryButtonText}>{t('requests.shared.tryAgain')}</Text>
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
              <Text style={styles.stateTitle}>{t(statusFilter ? 'requests.customerList.noMatchTitle' : pagination?.total === 0 ? 'requests.customerList.emptyTitle' : 'requests.customerList.emptyPageTitle')}</Text>
              <Text style={styles.stateCopy}>{t(statusFilter ? 'requests.customerList.noMatchBody' : pagination?.total === 0 ? 'requests.customerList.emptyBody' : 'requests.customerList.emptyPageBody')}</Text>
              {!statusFilter && <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/search')}
                style={styles.emptyButton}>
                <Text style={styles.emptyButtonText}>{t('requests.list.findServices')}</Text>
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
                  ? categories.get(item.categoryId) ?? t('requests.shared.serviceRequest')
                  : t('requests.shared.serviceRequest')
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
