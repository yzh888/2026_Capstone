import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { bookingsApi } from '@/src/api/bookings';
import { marketplaceApi } from '@/src/api/marketplace';
import { paymentsApi } from '@/src/api/payments';
import { serviceRequestsApi } from '@/src/api/serviceRequests';
import {
  BookingInformationSection,
  BookingSummaryCard,
} from '@/src/components/bookings/BookingDetailsSections';
import {
  bookingErrorMessage,
  paymentStatusText,
  type ProviderPaymentStatus,
} from '@/src/components/provider/providerLabels';
import { useAuth } from '@/src/context/AuthContext';
import i18n, { formatLocale } from '@/src/i18n';
import { customerBookingDetailStyles as styles } from '@/src/styles';
import { colors } from '@/src/theme';
import type { Booking, BookingStatus } from '@/src/types/bookings';
import type { Payment } from '@/src/types/payments';
import type { Location, Quote } from '@/src/types/serviceRequests';
import { userMessageText, type UserMessage } from '@/src/utils/errors';

type ProviderBookingAction = Exclude<BookingStatus, 'pending'>;

interface ProviderBookingDetailScreenProps {
  bottomContentInset?: number;
}


function relevantPayment(payments: Payment[], bookingId: string) {
  const matching = payments
    .filter(
      (payment) =>
        payment.bookingId === bookingId && payment.processor === 'stripe',
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    matching.find((payment) =>
      ['succeeded', 'authorized', 'pending', 'refunded'].includes(payment.status),
    ) ??
    matching[0] ??
    null
  );
}

function paymentStatusTone(status: ProviderPaymentStatus) {
  if (status === 'succeeded') return styles.statusConfirmed;
  if (status === 'authorized') return styles.statusInProgress;
  if (status === 'refunded') return styles.statusCompleted;
  if (['failed', 'cancelled', 'unavailable'].includes(status)) {
    return styles.statusCancelled;
  }
  return styles.statusPending;
}

function providerActions(status: BookingStatus): ProviderBookingAction[] {
  if (status === 'pending') return ['confirmed', 'cancelled'];
  if (status === 'confirmed') return ['in_progress', 'cancelled'];
  if (status === 'in_progress') return ['completed'];
  return [];
}

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default function ProviderBookingDetailScreen({
  bottomContentInset = 0,
}: ProviderBookingDetailScreenProps) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const userId = user?.id;
  const params = useLocalSearchParams<{
    bookingId?: string | string[];
    fromNotifications?: string | string[];
    notificationsReturnTo?: string | string[];
    notificationsReturnTab?: string | string[];
  }>();
  const bookingId = firstValue(params.bookingId);
  const fromNotifications = firstValue(params.fromNotifications) === '1';
  const notificationsReturnTo = firstValue(params.notificationsReturnTo);
  const notificationsReturnTab = firstValue(params.notificationsReturnTab);
  const goBackToBookings = () => {
    if (fromNotifications) {
      router.replace({
        pathname: '/(provider)/notifications',
        params: {
          ...(notificationsReturnTo ? { returnTo: notificationsReturnTo } : {}),
          ...(notificationsReturnTab ? { returnTab: notificationsReturnTab } : {}),
        },
      });
      return;
    }
    router.replace({ pathname: '/(provider)/jobs', params: { tab: 'bookings' } });
  };
  const [booking, setBooking] = useState<Booking | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [location, setLocation] = useState<Location | null>(null);
  const [paymentStatus, setPaymentStatus] =
    useState<ProviderPaymentStatus>('unpaid');
  const [screenStatus, setScreenStatus] =
    useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState<UserMessage | null>(null);
  const [refreshError, setRefreshError] = useState<UserMessage | null>(null);
  const [extrasFailed, setExtrasFailed] = useState(false);
  // The reason is kept as a message so the whole sentence is built in the current language.
  const [actionError, setActionError] = useState<UserMessage | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [activeAction, setActiveAction] = useState<ProviderBookingAction | null>(null);
  const actionLock = useRef(false);

  const load = useCallback(
    async (signal?: AbortSignal, initial = true) => {
      if (!bookingId || !userId) {
        setErrorMessage({ key: 'providerWorkspace.bookingDetail.missingId' });
        setScreenStatus('error');
        return false;
      }

      if (initial) setScreenStatus('loading');
      setErrorMessage(null);
      setRefreshError(null);

      try {
        const [{ booking: nextBooking }, { provider }] = await Promise.all([
          bookingsApi.get(bookingId, signal),
          marketplaceApi.currentProvider(signal),
        ]);
        if (
          nextBooking.providerId !== provider.id ||
          nextBooking.customerId === userId
        ) {
          setBooking(null);
          setErrorMessage({ key: 'providerWorkspace.bookingDetail.errors.notInAccount' });
          setScreenStatus('error');
          return false;
        }

        setBooking(nextBooking);
        setScreenStatus('ready');

        const extras = await Promise.allSettled([
          serviceRequestsApi.getQuote(nextBooking.quoteId, signal),
          marketplaceApi.locations(signal),
          paymentsApi.all(signal, true),
        ]);
        if (signal?.aborted) return false;

        const [quoteResult, locationsResult, paymentsResult] = extras;
        setQuote(quoteResult.status === 'fulfilled' ? quoteResult.value.quote : null);
        setLocation(
          locationsResult.status === 'fulfilled'
            ? locationsResult.value.locations.find(
                (item) => item.id === nextBooking.locationId,
              ) ?? null
            : null,
        );
        if (paymentsResult.status === 'fulfilled') {
          setPaymentStatus(
            relevantPayment(paymentsResult.value, nextBooking.id)?.status ?? 'unpaid',
          );
        } else {
          setPaymentStatus('unavailable');
        }
        setExtrasFailed(
          [quoteResult, locationsResult].some(
            (result) => result.status === 'rejected',
          ),
        );
        return true;
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return false;
        const message = bookingErrorMessage(error);
        if (initial) {
          setErrorMessage(message);
          setScreenStatus('error');
        } else {
          setRefreshError(message);
        }
        return false;
      }
    },
    [bookingId, userId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await load(undefined, false);
    setRefreshing(false);
  }, [load]);

  const performAction = useCallback(
    async (action: ProviderBookingAction) => {
      if (
        !booking ||
        actionLock.current ||
        !providerActions(booking.status).includes(action)
      ) {
        return;
      }

      actionLock.current = true;
      setActiveAction(action);
      setActionError(null);
      try {
        const result = await bookingsApi.updateStatus(booking.id, action);
        setBooking(result.booking);
      } catch (error) {
        setActionError(bookingErrorMessage(error));
      } finally {
        await load(undefined, false);
        actionLock.current = false;
        setActiveAction(null);
      }
    },
    [booking, load],
  );

  const confirmAction = (action: ProviderBookingAction) => {
    if (activeAction) return;
    Alert.alert(
      i18n.t(`bookings.actionQuestion.${action}`),
      action === 'cancelled'
        ? i18n.t('bookings.detail.cancelWarning')
        : i18n.t('bookings.detail.statusChangeWarning'),
      [
        { text: i18n.t('bookings.detail.keepStatus'), style: 'cancel' },
        {
          text: i18n.t(`bookings.actionYes.${action}`),
          style: action === 'cancelled' ? 'destructive' : 'default',
          onPress: () => void performAction(action),
        },
      ],
    );
  };

  if (screenStatus === 'loading') {
    return (
      <SafeAreaView edges={['top']} style={styles.safe}>
        <View style={styles.centerState}>
          <ActivityIndicator color={colors.primary} size="large" />
          <Text style={styles.stateTitle}>{t('bookings.detail.loading')}</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (screenStatus === 'error' || !booking) {
    return (
      <SafeAreaView edges={['top']} style={styles.safe}>
        <View style={styles.header}>
          <Pressable
            accessibilityLabel={t('providerWorkspace.bookingDetail.back')}
            accessibilityRole="button"
            onPress={goBackToBookings}
            style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}>
            <MaterialIcons color={colors.text} name="arrow-back" size={22} />
          </Pressable>
          <Text style={styles.headerTitle}>{t('bookings.detail.title')}</Text>
        </View>
        <View style={styles.centerState}>
          <MaterialIcons color={colors.error} name="error-outline" size={43} />
          <Text style={styles.stateTitle}>{t('providerWorkspace.bookingDetail.unavailableTitle')}</Text>
          <Text style={styles.stateCopy}>{errorMessage ? userMessageText(errorMessage) : ''}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => void load()}
            style={styles.primaryButton}>
            <Text style={styles.primaryButtonText}>{t('requests.shared.tryAgain')}</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const actions = providerActions(booking.status);
  const busy = activeAction !== null;

  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <View style={styles.header}>
        <Pressable
          accessibilityLabel={t('providerWorkspace.bookingDetail.back')}
          accessibilityRole="button"
          disabled={busy}
          onPress={goBackToBookings}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}>
          <MaterialIcons color={colors.text} name="arrow-back" size={22} />
        </Pressable>
        <View style={styles.headerCopy}>
          <Text style={styles.headerTitle}>{t('bookings.detail.title')}</Text>
          <Text style={styles.headerReference}>
            #{booking.id.slice(0, 8).toUpperCase()}
          </Text>
        </View>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: bottomContentInset + 32 },
        ]}
        refreshControl={
          <RefreshControl
            colors={[colors.primary]}
            enabled={!busy}
            onRefresh={refresh}
            refreshing={refreshing}
            tintColor={colors.primary}
          />
        }
        showsVerticalScrollIndicator={false}>
        {refreshError ? <Text style={styles.errorBanner}>{userMessageText(refreshError)}</Text> : null}

        <BookingSummaryCard
          booking={booking}
          counterpartyName={t('bookings.card.customer')}
          title={t('bookings.card.serviceBooking')}
        />

        {booking.status === 'pending' ? (
          <View style={styles.pendingBanner}>
            <MaterialIcons color={colors.accent} name="schedule" size={20} />
            <Text style={styles.pendingText}>{t('bookings.detail.awaitingConfirmation')}</Text>
          </View>
        ) : null}

        <BookingInformationSection booking={booking} location={location} quote={quote}>
          <View style={styles.quoteNote}>
            <View style={styles.summaryTopRow}>
              <Text style={styles.infoLabel}>{t('providerWorkspace.bookingDetail.paymentStatus').toLocaleUpperCase(formatLocale())}</Text>
              <View
                style={[
                  styles.statusBadge,
                  paymentStatusTone(paymentStatus),
                ]}>
                <Text style={styles.statusText}>
                  {paymentStatusText(paymentStatus)}
                </Text>
              </View>
            </View>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/(provider)/messages', params: { providerId: booking.providerId, bookingId: booking.id } })}
            style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}>
            <MaterialIcons color={colors.primary} name="chat-bubble-outline" size={20} />
            <Text style={styles.secondaryButtonText}>{t('providerWorkspace.bookingDetail.openConversation')}</Text>
          </Pressable>
        </BookingInformationSection>

        {extrasFailed ? (
          <View style={styles.extraErrorCard}>
            <Text style={styles.extraErrorText}>{t('bookings.detail.extrasFailed')}</Text>
            <Pressable
              accessibilityRole="button"
              disabled={refreshing || busy}
              onPress={() => void refresh()}>
              <Text style={styles.retryLink}>{t('bookings.detail.retryExtras')}</Text>
            </Pressable>
          </View>
        ) : null}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t('bookings.detail.manageTitle')}</Text>
          <View style={styles.card}>
            {actionError ? (
              <Text style={styles.errorBanner}>
                {t('bookings.detail.actionFailed', { error: userMessageText(actionError) })}
              </Text>
            ) : null}
            {actions.map((action) => {
              const isCancel = action === 'cancelled';
              const isActive = activeAction === action;
              return (
                <Pressable
                  accessibilityRole="button"
                  disabled={busy || refreshing}
                  key={action}
                  onPress={() => confirmAction(action)}
                  style={({ pressed }) => [
                    isCancel ? styles.cancelButton : styles.primaryButton,
                    (pressed || busy) && styles.pressed,
                  ]}>
                  {isActive && isCancel ? (
                    <ActivityIndicator
                      color={colors.error}
                      size="small"
                    />
                  ) : null}
                  <Text
                    style={
                      isCancel ? styles.cancelButtonText : styles.primaryButtonText
                    }>
                    {isActive ? t('bookings.detail.saving') : t(`bookings.actions.${action}`)}
                  </Text>
                </Pressable>
              );
            })}
            <Pressable
              accessibilityRole="button"
              disabled={busy || refreshing}
              onPress={() => void refresh()}
              style={({ pressed }) => [
                styles.secondaryButton,
                (pressed || refreshing) && styles.pressed,
              ]}>
              {refreshing ? (
                <ActivityIndicator color={colors.primary} size="small" />
              ) : null}
              <Text style={styles.secondaryButtonText}>
                {refreshing
                  ? t('providerWorkspace.bookingDetail.refreshing')
                  : t('bookings.detail.refreshStatus')}
              </Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
