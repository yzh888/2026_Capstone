import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useFocusEffect } from '@react-navigation/native';
import { Image } from 'expo-image';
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
import { ApiError } from '@/src/api/client';
import { marketplaceApi, resolvePublicMediaUrl } from '@/src/api/marketplace';
import { serviceRequestsApi } from '@/src/api/serviceRequests';
import { useAuth } from '@/src/context/AuthContext';
import i18n from '@/src/i18n';
import { customerBookingsStyles as styles } from '@/src/styles';
import { colors, spacing } from '@/src/theme';
import type { Booking, BookingStatus } from '@/src/types/bookings';
import type { ProviderProfile } from '@/src/types/marketplace';
import type { Pagination } from '@/src/types/search';
import type { ServiceRequest } from '@/src/types/serviceRequests';
import { bookingStatusLabel } from '@/src/utils/bookingLabels';
import { userMessageText, type UserMessage } from '@/src/utils/errors';
import { formatDateTime as formatAppDateTime, formatMoney } from '@/src/utils/format';
import { deviceTimezone } from '@/src/utils/timezone';

interface CustomerBookingsScreenProps {
  bottomContentInset?: number;
  header?: ReactNode;
}

const PAGE_SIZE = 10;
const DEVICE_TIMEZONE = deviceTimezone();

// Filters store a translation key; `label` is looked up when it is read, so it follows the language.
export interface BookingStatusFilter {
  labelKey: string;
  value?: BookingStatus;
  readonly label: string;
}

function makeStatusFilter(labelKey: string, value?: BookingStatus): BookingStatusFilter {
  return {
    labelKey,
    value,
    get label() {
      return i18n.t(labelKey, { defaultValue: value ?? labelKey });
    },
  };
}

export const BOOKING_STATUS_FILTERS: BookingStatusFilter[] = [
  makeStatusFilter('bookings.list.allStatuses'),
  makeStatusFilter('bookings.status.pending', 'pending'),
  makeStatusFilter('bookings.status.confirmed', 'confirmed'),
  makeStatusFilter('bookings.status.in_progress', 'in_progress'),
  makeStatusFilter('bookings.status.completed', 'completed'),
  makeStatusFilter('bookings.status.cancelled', 'cancelled'),
];

function formatDateTime(value: string) {
  return formatAppDateTime(value) || i18n.t('bookings.customerList.timeUnavailable');
}

function statusTone(status: BookingStatus) {
  if (status === 'confirmed') return styles.statusConfirmed;
  if (status === 'in_progress') return styles.statusInProgress;
  if (status === 'completed') return styles.statusCompleted;
  if (status === 'cancelled') return styles.statusCancelled;
  return styles.statusPending;
}

function bookingListError(error: unknown): UserMessage {
  // Server errors keep the original error so they are translated when shown.
  if (error instanceof ApiError) return { error };
  return { key: 'bookings.customerList.loadFailed' };
}

function ServiceImage({ imageUrl, label }: { imageUrl?: string; label: string }) {
  const { t } = useTranslation();
  const [failed, setFailed] = useState(false);
  const resolvedUrl = resolvePublicMediaUrl(imageUrl ?? null);

  return (
    <View style={styles.imageFrame}>
      {resolvedUrl && !failed ? (
        <Image
          accessibilityLabel={t('bookings.customerList.serviceImage', { label })}
          contentFit="cover"
          onError={() => setFailed(true)}
          source={{ uri: resolvedUrl }}
          style={styles.image}
        />
      ) : (
        <MaterialIcons color={colors.primary} name="home-repair-service" size={34} />
      )}
    </View>
  );
}

export function BookingCard({
  booking,
  counterpartyName,
  imageUrl,
  onPress,
  request,
  showImage = true,
}: {
  booking: Booking;
  counterpartyName?: string;
  imageUrl?: string;
  onPress?: () => void;
  request?: ServiceRequest;
  showImage?: boolean;
}) {
  const { t } = useTranslation();
  const summary = request?.rawQuery || t('bookings.card.serviceBooking');
  return (
    <Pressable
      accessibilityLabel={t('bookings.customerList.viewBookingLabel', { summary })}
      accessibilityRole="button"
      onPress={
        onPress ??
        (() =>
          router.push({
            pathname: '/booking-detail',
            params: {
              bookingId: booking.id,
              activityReturnTab: 'bookings',
              fromNotifications: '',
              notificationsReturnTo: '',
              notificationsReturnTab: '',
            },
          }))
      }
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}>
      {showImage ? <ServiceImage imageUrl={imageUrl} label={summary} /> : null}
      <View style={styles.cardBody}>
        <View style={styles.cardTopRow}>
          <View style={styles.cardHeading}>
            <Text numberOfLines={1} style={styles.providerName}>
              {counterpartyName || t('bookings.card.serviceProvider')}
            </Text>
            <Text numberOfLines={2} style={styles.summary}>
              {summary}
            </Text>
          </View>
          <View style={[styles.statusBadge, statusTone(booking.status)]}>
            <Text style={styles.statusText}>{bookingStatusLabel(booking.status)}</Text>
          </View>
        </View>

        <View style={styles.facts}>
          <View style={styles.factRow}>
            <MaterialIcons color={colors.muted} name="schedule" size={18} />
            <Text style={styles.factText}>
              {formatDateTime(booking.startsAt)} · {DEVICE_TIMEZONE}
            </Text>
          </View>
          <View style={styles.factRow}>
            <MaterialIcons color={colors.muted} name="payments" size={18} />
            <Text style={styles.factText}>
              {formatMoney(booking.agreedPriceMinor, booking.currency)}
            </Text>
          </View>
        </View>

        <View style={styles.cardFooter}>
          <Text style={styles.reference}>
            {t('bookings.facts.bookingRefValue', {
              ref: booking.id.slice(0, 8).toUpperCase(),
            })}
          </Text>
          <View style={styles.viewAction}>
            <Text style={styles.viewActionText}>{t('bookings.card.viewBooking')}</Text>
            <MaterialIcons color={colors.primary} name="arrow-forward" size={18} />
          </View>
        </View>
      </View>
    </Pressable>
  );
}

export default function CustomerBookingsScreen({
  bottomContentInset = 0,
  header,
}: CustomerBookingsScreenProps) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [statusFilter, setStatusFilter] = useState<BookingStatus | undefined>();
  const [providers, setProviders] = useState(new Map<string, ProviderProfile>());
  const [requests, setRequests] = useState(new Map<string, ServiceRequest>());
  const [serviceImages, setServiceImages] = useState(new Map<string, string>());
  const [screenStatus, setScreenStatus] =
    useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState<UserMessage | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadingMoreRef = useRef(false);

  const fetchCustomerPage = useCallback(
    async (startPage: number, signal?: AbortSignal) => {
      let page = startPage;
      let lastPagination: Pagination | null = null;
      const customerBookings: Booking[] = [];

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
        customerBookings.push(
          ...response.bookings.filter((booking) => booking.customerId === user?.id),
        );
        page += 1;
      } while (
        customerBookings.length === 0 &&
        lastPagination &&
        page <= lastPagination.totalPages
      );

      return { bookings: customerBookings, pagination: lastPagination };
    },
    [statusFilter, user?.id],
  );

  const loadFirstPage = useCallback(
    async (signal?: AbortSignal, background = false) => {
      if (!background) setScreenStatus('loading');
      setErrorMessage(null);
      try {
        const result = await fetchCustomerPage(1, signal);
        setBookings(result.bookings);
        setPagination(result.pagination);
        setScreenStatus('ready');
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return;
        setErrorMessage(bookingListError(error));
        setScreenStatus('error');
      }
    },
    [fetchCustomerPage],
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
    const providerIds = [...new Set(bookings.map((booking) => booking.providerId))];
    const requestIds = [...new Set(bookings.map((booking) => booking.serviceRequestId))];

    if (!bookings.length) {
      setProviders(new Map());
      setRequests(new Map());
      setServiceImages(new Map());
      return () => controller.abort();
    }

    void Promise.all([
      Promise.allSettled(
        providerIds.map((providerId) => marketplaceApi.provider(providerId, controller.signal)),
      ),
      Promise.allSettled(
        requestIds.map((requestId) => serviceRequestsApi.get(requestId, controller.signal)),
      ),
      Promise.allSettled(
        providerIds.map((providerId) => marketplaceApi.portfolio(providerId, controller.signal)),
      ),
    ]).then(([providerResults, requestResults, portfolioResults]) => {
      if (controller.signal.aborted) return;
      setProviders(
        new Map(
          providerResults.flatMap((result) =>
            result.status === 'fulfilled'
              ? [[result.value.provider.id, result.value.provider] as const]
              : [],
          ),
        ),
      );
      setRequests(
        new Map(
          requestResults.flatMap((result) =>
            result.status === 'fulfilled'
              ? [[result.value.serviceRequest.id, result.value.serviceRequest] as const]
              : [],
          ),
        ),
      );
      const nextImages = new Map<string, string>();
      portfolioResults.forEach((result) => {
        if (result.status !== 'fulfilled') return;
        result.value.items.forEach((item) => {
          const imageUrl = item.thumbnailUrl || item.mediaUrl;
          if (
            item.mediaType === 'image' &&
            item.serviceId &&
            imageUrl &&
            !nextImages.has(item.serviceId)
          ) {
            nextImages.set(item.serviceId, imageUrl);
          }
        });
      });
      setServiceImages(nextImages);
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
      !pagination ||
      pagination.page >= pagination.totalPages
    ) {
      return;
    }

    loadingMoreRef.current = true;
    setLoadingMore(true);
    setErrorMessage(null);
    try {
      const result = await fetchCustomerPage(pagination.page + 1);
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
  }, [fetchCustomerPage, pagination]);

  const listContentStyle = useMemo(
    () => [styles.listContent, { paddingBottom: bottomContentInset + spacing.xl }],
    [bottomContentInset],
  );

  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      {header ?? (
        <View style={styles.header}>
          <Text style={styles.eyebrow}>{t('bookings.customerList.eyebrow')}</Text>
          <Text style={styles.title}>{t('bookings.list.title')}</Text>
          <Text style={styles.subtitle}>{t('bookings.customerList.subtitle')}</Text>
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
          <Text style={styles.stateTitle}>{t('bookings.customerList.loading')}</Text>
        </View>
      ) : screenStatus === 'error' ? (
        <View style={styles.centerState}>
          <MaterialIcons color={colors.error} name="error-outline" size={43} />
          <Text style={styles.stateTitle}>{t('bookings.customerList.loadFailedTitle')}</Text>
          <Text style={styles.stateCopy}>{errorMessage ? userMessageText(errorMessage) : ''}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => void loadFirstPage()}
            style={styles.retryButton}>
            <Text style={styles.retryButtonText}>{t('bookings.shell.tryAgain')}</Text>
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
                  <Text style={styles.inlineRetryText}>{t('bookings.shell.tryAgain')}</Text>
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
                {statusFilter ? t('bookings.list.noMatchText') : t('bookings.list.noBookingsText')}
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
              counterpartyName={providers.get(item.providerId)?.businessName}
              imageUrl={item.serviceId ? serviceImages.get(item.serviceId) : undefined}
              request={requests.get(item.serviceRequestId)}
            />
          )}
          showsVerticalScrollIndicator={false}
        />
      )}
    </SafeAreaView>
  );
}
