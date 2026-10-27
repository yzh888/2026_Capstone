import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useFocusEffect } from '@react-navigation/native';
import { router } from 'expo-router';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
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

import { bookingsApi } from '@/src/api/bookings';
import { marketplaceApi } from '@/src/api/marketplace';
import { serviceRequestsApi } from '@/src/api/serviceRequests';
import { failureMessage } from '@/src/components/provider/providerLabels';
import {
  BookingCard,
  BOOKING_STATUS_FILTERS,
} from '@/src/screens/CustomerBookingsScreen';
import { customerBookingsStyles as styles } from '@/src/styles';
import { colors, spacing } from '@/src/theme';
import type { Booking, BookingStatus } from '@/src/types/bookings';
import type { Pagination } from '@/src/types/search';
import type { ServiceRequest } from '@/src/types/serviceRequests';
import { userMessageText, type UserMessage } from '@/src/utils/errors';

const PAGE_SIZE = 10;

interface ProviderBookingsScreenProps {
  header?: ReactNode;
}

function bookingListError(error: unknown): UserMessage {
  return failureMessage(error, 'providerWorkspace.bookingList.loadFailed');
}

export default function ProviderBookingsScreen({ header }: ProviderBookingsScreenProps) {
  const { t } = useTranslation();
  const tabBarHeight = useBottomTabBarHeight();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [providerId, setProviderId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<BookingStatus | undefined>();
  const [requests, setRequests] = useState(new Map<string, ServiceRequest>());
  const [screenStatus, setScreenStatus] =
    useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState<UserMessage | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadingMoreRef = useRef(false);
  const firstPageFlight = useRef<Promise<void> | null>(null);

  const fetchProviderPage = useCallback(
    async (startPage: number, currentProviderId: string, signal?: AbortSignal) => {
      let page = startPage;
      let lastPagination: Pagination | null = null;
      const providerBookings: Booking[] = [];

      do {
        if (signal?.aborted) {
          const abortError = new Error('The operation was aborted.');
          abortError.name = 'AbortError';
          throw abortError;
        }

        const response = await bookingsApi.list({
          page,
          limit: PAGE_SIZE,
          status: statusFilter,
          signal,
        });
        lastPagination = response.pagination;
        providerBookings.push(
          ...response.bookings.filter(
            (booking) => booking.providerId === currentProviderId,
          ),
        );
        page += 1;
      } while (
        providerBookings.length === 0 &&
        lastPagination &&
        page <= lastPagination.totalPages
      );

      return { bookings: providerBookings, pagination: lastPagination };
    },
    [statusFilter],
  );

  const loadFirstPage = useCallback(
    async (signal?: AbortSignal, background = false) => {
      if (firstPageFlight.current) return firstPageFlight.current;
      if (!background) setScreenStatus('loading');
      setErrorMessage(null);
      const task = (async () => {
        try {
          const { provider } = await marketplaceApi.currentProvider(signal);
          const result = await fetchProviderPage(1, provider.id, signal);
          setProviderId(provider.id);
          setBookings(result.bookings);
          setPagination(result.pagination);
          setScreenStatus('ready');
        } catch (error) {
          if (error instanceof Error && error.name === 'AbortError') return;
          setErrorMessage(bookingListError(error));
          setScreenStatus('error');
        }
      })();
      firstPageFlight.current = task;
      try {
        await task;
      } finally {
        if (firstPageFlight.current === task) firstPageFlight.current = null;
      }
    },
    [fetchProviderPage],
  );

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      void loadFirstPage(controller.signal);
      return () => controller.abort();
    }, [loadFirstPage]),
  );

  useEffect(() => {
    const controller = new AbortController();
    const requestIds = [...new Set(bookings.map((booking) => booking.serviceRequestId))];

    if (!requestIds.length) {
      setRequests(new Map());
      return () => controller.abort();
    }

    void Promise.allSettled(
      requestIds.map((requestId) =>
        serviceRequestsApi.get(requestId, controller.signal),
      ),
    ).then((results) => {
      if (controller.signal.aborted) return;
      setRequests(
        new Map(
          results.flatMap((result) =>
            result.status === 'fulfilled'
              ? [[result.value.serviceRequest.id, result.value.serviceRequest] as const]
              : [],
          ),
        ),
      );
    });

    return () => controller.abort();
  }, [bookings]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await loadFirstPage(undefined, true);
    setRefreshing(false);
  }, [loadFirstPage]);

  const loadMore = useCallback(async () => {
    if (
      loadingMoreRef.current ||
      !providerId ||
      !pagination ||
      pagination.page >= pagination.totalPages
    ) {
      return;
    }

    loadingMoreRef.current = true;
    setLoadingMore(true);
    setErrorMessage(null);
    try {
      const result = await fetchProviderPage(pagination.page + 1, providerId);
      setBookings((current) => [
        ...current,
        ...result.bookings.filter(
          (booking) => !current.some((item) => item.id === booking.id),
        ),
      ]);
      setPagination(result.pagination);
    } catch (error) {
      setErrorMessage(bookingListError(error));
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [fetchProviderPage, pagination, providerId]);

  const listContentStyle = useMemo(
    () => [styles.listContent, { paddingBottom: tabBarHeight + spacing.xl }],
    [tabBarHeight],
  );

  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      {header ?? (
        <View style={styles.header}>
          <Text style={styles.eyebrow}>{t('providerWorkspace.bookingList.kicker')}</Text>
          <Text style={styles.title}>{t('bookings.list.title')}</Text>
          <Text style={styles.subtitle}>{t('providerWorkspace.bookingList.subtitle')}</Text>
        </View>
      )}

      <ScrollView
        contentContainerStyle={styles.filterContent}
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filterScroll}>
        {BOOKING_STATUS_FILTERS.map((filter) => {
          const selected = statusFilter === filter.value;
          return (
            <Pressable
              accessibilityRole="button"
              key={filter.labelKey}
              onPress={() => setStatusFilter(filter.value)}
              style={[styles.filterChip, selected && styles.filterChipSelected]}>
              <Text
                style={[
                  styles.filterChipText,
                  selected && styles.filterChipTextSelected,
                ]}>
                {t(filter.labelKey)}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {screenStatus === 'loading' ? (
        <View style={styles.centerState}>
          <ActivityIndicator color={colors.primary} size="large" />
          <Text style={styles.stateTitle}>{t('providerWorkspace.bookingList.loading')}</Text>
        </View>
      ) : screenStatus === 'error' ? (
        <View style={styles.centerState}>
          <MaterialIcons color={colors.error} name="error-outline" size={43} />
          <Text style={styles.stateTitle}>{t('providerWorkspace.bookingList.loadErrorTitle')}</Text>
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
          data={bookings}
          keyExtractor={(booking) => booking.id}
          ListHeaderComponent={
            errorMessage ? (
              <View style={styles.inlineError}>
                <Text style={styles.inlineErrorText}>{userMessageText(errorMessage)}</Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void loadMore()}
                  style={styles.inlineRetryButton}>
                  <Text style={styles.inlineRetryText}>{t('requests.shared.tryAgain')}</Text>
                </Pressable>
              </View>
            ) : null
          }
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <View style={styles.emptyIcon}>
                <MaterialIcons color={colors.primary} name="event-note" size={34} />
              </View>
              <Text style={styles.stateTitle}>
                {statusFilter ? t('bookings.list.noMatchTitle') : t('bookings.list.noBookingsTitle')}
              </Text>
              <Text style={styles.stateCopy}>
                {statusFilter
                  ? t('bookings.list.noMatchText')
                  : t('providerWorkspace.bookingList.emptyText')}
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
            <BookingCard
              booking={item}
              counterpartyName={t('bookings.card.customer')}
              onPress={() =>
                router.push({
                  pathname: '/(provider)/bookings/[bookingId]',
                  params: { bookingId: item.id },
                })
              }
              request={requests.get(item.serviceRequestId)}
              showImage={false}
            />
          )}
          showsVerticalScrollIndicator={false}
        />
      )}
    </SafeAreaView>
  );
}
