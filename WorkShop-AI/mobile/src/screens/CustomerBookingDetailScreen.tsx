import { BookingReviewForm } from '@/src/components/ratings/Ratings';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useStripe } from '@stripe/stripe-react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { bookingsApi } from '@/src/api/bookings';
import { marketplaceApi } from '@/src/api/marketplace';
import {
  getStripePaymentSession,
  paymentsApi,
  presentStripePaymentSession,
  rememberStripePaymentSession,
} from '@/src/api/payments';
import { serviceRequestsApi } from '@/src/api/serviceRequests';
import {
  BookingInformationSection,
  BookingSummaryCard,
  formatBookingDateTime,
  formatBookingMoney,
} from '@/src/components/bookings/BookingDetailsSections';
import { useAuth } from '@/src/context/AuthContext';
import i18n, { formatLocale } from '@/src/i18n';
import { customerBookingDetailStyles as styles } from '@/src/styles';
import { colors } from '@/src/theme';
import type { Booking } from '@/src/types/bookings';
import type { ProviderProfile } from '@/src/types/marketplace';
import type { Payment, PaymentStatus } from '@/src/types/payments';
import type { Location, Quote, ServiceRequest } from '@/src/types/serviceRequests';
import { customerBookingError } from '@/src/utils/bookingLabels';
import { TranslatableError, userMessageText, type UserMessage } from '@/src/utils/errors';
import { paymentStartError, paymentStatusLabel } from '@/src/utils/paymentMessages';

interface CustomerBookingDetailScreenProps {
  bottomContentInset?: number;
}

const STRIPE_PUBLISHABLE_KEY =
  process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY?.trim() || '';

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

// An action error keeps its message (not translated text). Errors from a failed
// cancellation also ask the customer to check the refreshed status.
interface ActionError {
  message: UserMessage;
  afterCancel?: boolean;
}

function actionErrorText(actionError: ActionError) {
  const text = userMessageText(actionError.message);
  return actionError.afterCancel
    ? i18n.t('bookings.detail.actionFailed', { error: text })
    : text;
}

function paymentStatusTone(status: PaymentStatus) {
  if (status === 'succeeded') return styles.statusConfirmed;
  if (status === 'authorized') return styles.statusInProgress;
  if (status === 'failed' || status === 'cancelled') return styles.statusCancelled;
  if (status === 'refunded') return styles.statusCompleted;
  return styles.statusPending;
}

function relevantPayment(payments: Payment[]) {
  return (
    payments.find((payment) =>
      ['succeeded', 'authorized', 'pending', 'refunded'].includes(payment.status),
    ) ??
    payments[0] ??
    null
  );
}

function stripePaymentsForBooking(payments: Payment[], bookingId: string) {
  return payments
    .filter(
      (payment) =>
        payment.bookingId === bookingId && payment.processor === 'stripe',
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function PaymentSection({
  payments,
  loading,
  unavailable,
  canPay,
  resumeExisting,
  submitting,
  onPay,
}: {
  payments: Payment[];
  loading: boolean;
  unavailable: boolean;
  canPay: boolean;
  resumeExisting: boolean;
  submitting: boolean;
  onPay: () => void;
}) {
  const { t } = useTranslation();
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const currentPayment = relevantPayment(payments);
  const hasActivePayment = payments.some((payment) =>
    ['pending', 'authorized'].includes(payment.status),
  );

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{t('bookings.detail.paymentTitle')}</Text>
      <View style={styles.card}>
        {loading ? (
          <View style={styles.infoRow}>
            <ActivityIndicator color={colors.primary} size="small" />
            <Text style={styles.infoValue}>{t('payments.paymentSection.checking')}</Text>
          </View>
        ) : unavailable ? (
          <Text style={styles.errorBanner}>{t('payments.paymentSection.unavailable')}</Text>
        ) : (
          <>
            <View style={styles.summaryTopRow}>
              <View style={styles.infoCopy}>
                <Text style={styles.infoLabel}>{t('payments.paymentSection.currentStatus').toLocaleUpperCase(formatLocale())}</Text>
                {!currentPayment ? (
                  <Text style={styles.infoValue}>{t('bookings.payment.unpaid')}</Text>
                ) : null}
              </View>
              {currentPayment ? (
                <View
                  style={[
                    styles.statusBadge,
                    paymentStatusTone(currentPayment.status),
                  ]}>
                  <Text style={styles.statusText}>
                    {paymentStatusLabel(currentPayment.status)}
                  </Text>
                </View>
              ) : null}
            </View>

            {currentPayment ? (
              <>
                <View style={styles.infoRow}>
                  <View style={styles.infoIcon}>
                    <MaterialIcons color={colors.primary} name="payments" size={19} />
                  </View>
                  <View style={styles.infoCopy}>
                    <Text style={styles.infoLabel}>{t('payments.paymentSection.amount').toLocaleUpperCase(formatLocale())}</Text>
                    <Text style={styles.infoValue}>
                      {formatBookingMoney(
                        currentPayment.amountMinor,
                        currentPayment.currency,
                      )}{' '}
                      ({currentPayment.currency})
                    </Text>
                  </View>
                </View>
                {currentPayment.paidAt ? (
                  <View style={styles.infoRow}>
                    <View style={styles.infoIcon}>
                      <MaterialIcons
                        color={colors.primary}
                        name="event-available"
                        size={19}
                      />
                    </View>
                    <View style={styles.infoCopy}>
                      <Text style={styles.infoLabel}>{t('payments.paymentSection.paidAt').toLocaleUpperCase(formatLocale())}</Text>
                      <Text style={styles.infoValue}>
                        {formatBookingDateTime(currentPayment.paidAt)}
                      </Text>
                    </View>
                  </View>
                ) : null}

              </>
            ) : (
              <Text style={styles.stateCopy}>{t('payments.paymentSection.noRecords')}</Text>
            )}
            {canPay ? (
              <Pressable
                accessibilityRole="button"
                disabled={submitting}
                onPress={onPay}
                style={({ pressed }) => [
                  styles.primaryButton,
                  (pressed || submitting) && styles.pressed,
                ]}>
                {submitting ? (
                  <ActivityIndicator color={colors.white} size="small" />
                ) : null}
                <Text style={styles.primaryButtonText}>
                  {submitting
                    ? t('payments.paymentSection.preparing')
                    : resumeExisting
                      ? t('payments.paymentSection.review')
                      : hasActivePayment
                      ? t('payments.paymentSection.check')
                      : t('bookings.payment.payNow')}
                </Text>
              </Pressable>
            ) : null}
            {currentPayment ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: historyExpanded }}
                  onPress={() => setHistoryExpanded((current) => !current)}
                  style={styles.summaryTopRow}>
                  <View style={styles.infoCopy}>
                    <Text style={styles.infoLabel}>{t('payments.paymentSection.history').toLocaleUpperCase(formatLocale())}</Text>
                    <Text style={styles.stateCopy}>
                      {t('bookings.payment.transactions', { count: payments.length })}
                    </Text>
                  </View>
                  <MaterialIcons
                    color={colors.primary}
                    name={historyExpanded ? 'expand-less' : 'expand-more'}
                    size={24}
                  />
                </Pressable>
                {historyExpanded
                  ? payments.map((payment) => (
                      <View key={payment.id} style={styles.quoteNote}>
                        <View style={styles.summaryTopRow}>
                          <View style={styles.infoCopy}>
                            <Text style={styles.infoValue}>
                              {formatBookingMoney(payment.amountMinor, payment.currency)}{' '}
                              ({payment.currency})
                            </Text>
                            <Text style={styles.infoLabel}>
                              {payment.paidAt
                                ? t('payments.paymentSection.paidOn', {
                                    date: formatBookingDateTime(payment.paidAt),
                                  })
                                : t('payments.paymentSection.createdOn', {
                                    date: formatBookingDateTime(payment.createdAt),
                                  })}
                            </Text>
                          </View>
                          <View
                            style={[
                              styles.statusBadge,
                              paymentStatusTone(payment.status),
                            ]}>
                            <Text style={styles.statusText}>
                              {paymentStatusLabel(payment.status)}
                            </Text>
                          </View>
                        </View>
                      </View>
                    ))
                  : null}
              </>
            ) : null}
          </>
        )}
      </View>
    </View>
  );
}

export default function CustomerBookingDetailScreen({
  bottomContentInset = 0,
}: CustomerBookingDetailScreenProps) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { initPaymentSheet, presentPaymentSheet } = useStripe();
  const userId = user?.id;
  const params = useLocalSearchParams<{
    bookingId?: string | string[];
    paymentRefreshAt?: string | string[];
    fromNotifications?: string | string[];
    notificationsReturnTo?: string | string[];
    notificationsReturnTab?: string | string[];
    activityReturnTab?: string | string[];
  }>();
  const bookingId = firstValue(params.bookingId);
  const paymentRefreshAt = firstValue(params.paymentRefreshAt);
  const fromNotifications = firstValue(params.fromNotifications) === '1';
  const notificationsReturnTo = firstValue(params.notificationsReturnTo);
  const notificationsReturnTab = firstValue(params.notificationsReturnTab);
  const activityReturnTab = firstValue(params.activityReturnTab);
  const goBack = () => {
    if (fromNotifications) {
      router.replace({
        pathname: '/(tabs)/notifications',
        params: {
          ...(notificationsReturnTo ? { returnTo: notificationsReturnTo } : {}),
          ...(notificationsReturnTab ? { returnTab: notificationsReturnTab } : {}),
        },
      });
      return;
    }
    if (activityReturnTab === 'bookings') {
      router.replace({ pathname: '/(tabs)/activity', params: { tab: 'bookings' } });
      return;
    }
    router.back();
  };
  const [booking, setBooking] = useState<Booking | null>(null);
  const [request, setRequest] = useState<ServiceRequest | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [provider, setProvider] = useState<ProviderProfile | null>(null);
  const [location, setLocation] = useState<Location | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [paymentsLoading, setPaymentsLoading] = useState(true);
  const [paymentsUnavailable, setPaymentsUnavailable] = useState(false);
  const [screenStatus, setScreenStatus] =
    useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState<UserMessage | null>(null);
  const [refreshError, setRefreshError] = useState<UserMessage | null>(null);
  const [extrasFailed, setExtrasFailed] = useState(false);
  const [actionError, setActionError] = useState<ActionError | null>(null);
  const [cancelSucceeded, setCancelSucceeded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [paymentSubmitting, setPaymentSubmitting] = useState(false);
  const cancelLock = useRef(false);
  const paymentLock = useRef(false);
  const hasFocused = useRef(false);

  const load = useCallback(
    async (signal?: AbortSignal, initial = true) => {
      if (!bookingId || !userId) {
        setErrorMessage({ key: 'bookings.customerDetail.bookingIdMissing' });
        setScreenStatus('error');
        return false;
      }

      if (initial) {
        setScreenStatus('loading');
        setPaymentsLoading(true);
      }
      setErrorMessage(null);
      setRefreshError(null);

      try {
        const { booking: nextBooking } = await bookingsApi.get(bookingId, signal);
        if (nextBooking.customerId !== userId) {
          setBooking(null);
          setErrorMessage({ key: 'bookings.customerDetail.notInAccount' });
          setScreenStatus('error');
          return false;
        }

        setBooking(nextBooking);
        setScreenStatus('ready');

        const extras = await Promise.allSettled([
          serviceRequestsApi.get(nextBooking.serviceRequestId, signal),
          serviceRequestsApi.getQuote(nextBooking.quoteId, signal),
          marketplaceApi.provider(nextBooking.providerId, signal),
          marketplaceApi.locations(signal),
          paymentsApi.all(signal, true),
        ]);
        if (signal?.aborted) return false;

        const [
          requestResult,
          quoteResult,
          providerResult,
          locationsResult,
          paymentsResult,
        ] = extras;
        setRequest(
          requestResult.status === 'fulfilled' &&
            requestResult.value.serviceRequest.customerId === userId
            ? requestResult.value.serviceRequest
            : null,
        );
        setQuote(quoteResult.status === 'fulfilled' ? quoteResult.value.quote : null);
        setProvider(
          providerResult.status === 'fulfilled' ? providerResult.value.provider : null,
        );
        setLocation(
          locationsResult.status === 'fulfilled'
            ? locationsResult.value.locations.find(
                (item) => item.id === nextBooking.locationId,
              ) ?? null
            : null,
        );
        if (paymentsResult.status === 'fulfilled') {
          setPayments(
            stripePaymentsForBooking(paymentsResult.value, nextBooking.id),
          );
          setPaymentsUnavailable(false);
        } else {
          setPaymentsUnavailable(true);
        }
        setPaymentsLoading(false);
        setExtrasFailed(extras.some((result) => result.status === 'rejected'));
        return true;
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return false;
        const message = customerBookingError(error);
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
  }, [load, paymentRefreshAt]);

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      if (hasFocused.current) {
        void load(controller.signal, false);
      } else {
        hasFocused.current = true;
      }

      const subscription = AppState.addEventListener('change', (nextState) => {
        if (nextState === 'active') void load(undefined, false);
      });
      return () => {
        controller.abort();
        subscription.remove();
      };
    }, [load]),
  );

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await load(undefined, false);
    setRefreshing(false);
  }, [load]);

  const cancelBooking = useCallback(async () => {
    if (
      !booking ||
      !['pending', 'confirmed'].includes(booking.status) ||
      cancelLock.current
    ) {
      return;
    }

    cancelLock.current = true;
    setCancelling(true);
    setActionError(null);
    setCancelSucceeded(false);
    let cancelled = false;
    try {
      const result = await bookingsApi.cancel(booking.id);
      setBooking(result.booking);
      cancelled = true;
    } catch (error) {
      setActionError({ message: customerBookingError(error), afterCancel: true });
    } finally {
      await load(undefined, false);
      if (cancelled) setCancelSucceeded(true);
      cancelLock.current = false;
      setCancelling(false);
    }
  }, [booking, load]);

  const confirmCancel = () => {
    if (!booking || cancelling) return;
    // An open native alert does not rerender, so its text is translated as it opens.
    Alert.alert(
      i18n.t('bookings.actionQuestion.cancelled'),
      i18n.t('bookings.detail.cancelWarning'),
      [
        { text: i18n.t('bookings.customerDetail.keepBooking'), style: 'cancel' },
        {
          text: i18n.t('bookings.customerDetail.cancelBooking'),
          style: 'destructive',
          onPress: () => void cancelBooking(),
        },
      ],
    );
  };

  const startPayment = useCallback(async () => {
    if (
      !booking ||
      booking.customerId !== userId ||
      booking.status !== 'confirmed' ||
      paymentLock.current
    ) {
      return;
    }

    paymentLock.current = true;
    setPaymentSubmitting(true);
    setActionError(null);
    setCancelSucceeded(false);
    let createdPaymentId: string | null = null;
    let creationStarted = false;

    const showResult = (
      paymentId: string,
      sheetOutcome: 'completed' | 'cancelled' | 'error' | 'init_error',
    ) => {
      router.push({
        pathname: '/payment-result',
        params: { bookingId: booking.id, paymentId, sheetOutcome },
      });
    };

    try {
      if (!STRIPE_PUBLISHABLE_KEY) {
        throw new TranslatableError('payments.startErrors.appNotConfigured');
      }

      const latestBooking = (await bookingsApi.get(booking.id, undefined, true)).booking;
      setBooking(latestBooking);
      if (
        latestBooking.customerId !== userId ||
        latestBooking.status !== 'confirmed'
      ) {
        setActionError({ message: { key: 'payments.errors.notConfirmed' } });
        return;
      }

      const latestPayments = stripePaymentsForBooking(
        await paymentsApi.all(undefined, true),
        booking.id,
      );
      setPayments(latestPayments);
      setPaymentsUnavailable(false);

      if (latestPayments.some((payment) => payment.status === 'succeeded')) {
        setActionError({ message: { key: 'payments.startErrors.BOOKING_ALREADY_PAID' } });
        return;
      }

      const activePayment = latestPayments.find((payment) =>
        ['pending', 'authorized'].includes(payment.status),
      );
      if (activePayment) {
        try {
          await paymentsApi.syncStripe(activePayment.id);
        } catch {
          // The result page retries sync and falls back to a fresh payment list.
        }
        showResult(activePayment.id, 'completed');
        return;
      }

      const retryablePayment = latestPayments.find(
        (payment) =>
          payment.status === 'failed' &&
          Boolean(getStripePaymentSession(payment.id, booking.id)),
      );
      if (retryablePayment) {
        showResult(retryablePayment.id, 'error');
        return;
      }

      const existingPayment = latestPayments[0];
      if (existingPayment) {
        showResult(existingPayment.id, 'error');
        return;
      }

      creationStarted = true;
      const session = await paymentsApi.createStripe(booking.id);
      createdPaymentId = session.payment?.id || null;
      if (
        !createdPaymentId ||
        session.payment.bookingId !== booking.id ||
        session.payment.processor !== 'stripe' ||
        !session.stripe?.paymentIntentId ||
        !session.stripe.clientSecret ||
        session.payment.externalPaymentId !== session.stripe.paymentIntentId
      ) {
        throw new TranslatableError('payments.startErrors.incompleteSession');
      }

      rememberStripePaymentSession(session);
      setPayments([session.payment]);

      const sheetOutcome = await presentStripePaymentSession(
        session.stripe.clientSecret,
        {
          initPaymentSheet,
          presentPaymentSheet,
        },
      );

      try {
        await paymentsApi.syncStripe(createdPaymentId);
      } catch {
        // The result page retries sync and keeps unknown results non-final.
      }
      showResult(createdPaymentId, sheetOutcome);
    } catch (error) {
      if (createdPaymentId) {
        showResult(createdPaymentId, 'error');
      } else if (creationStarted) {
        try {
          const recoveredPayments = stripePaymentsForBooking(
            await paymentsApi.all(undefined, true),
            booking.id,
          );
          setPayments(recoveredPayments);
          const recovered = recoveredPayments.find((item) =>
            Boolean(item.externalPaymentId),
          );
          if (recovered) {
            showResult(recovered.id, 'error');
          } else {
            setPaymentsUnavailable(recoveredPayments.length === 0);
            setActionError({
              message: {
                key:
                  recoveredPayments.length > 0
                    ? 'payments.startErrors.statusCheckNeeded'
                    : 'payments.startErrors.creationUncertain',
              },
            });
          }
        } catch {
          setPaymentsUnavailable(true);
          setActionError({ message: { key: 'payments.startErrors.creationUncertain' } });
        }
      } else {
        setActionError({ message: paymentStartError(error) });
      }
    } finally {
      paymentLock.current = false;
      setPaymentSubmitting(false);
    }
  }, [booking, initPaymentSheet, presentPaymentSheet, userId]);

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
            accessibilityLabel={t('bookings.customerDetail.backToBookings')}
            accessibilityRole="button"
            onPress={goBack}
            style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}>
            <MaterialIcons color={colors.text} name="arrow-back" size={22} />
          </Pressable>
          <Text style={styles.headerTitle}>{t('bookings.detail.title')}</Text>
        </View>
        <View style={styles.centerState}>
          <MaterialIcons color={colors.error} name="error-outline" size={43} />
          <Text style={styles.stateTitle}>{t('bookings.customerDetail.unavailableTitle')}</Text>
          <Text style={styles.stateCopy}>{errorMessage ? userMessageText(errorMessage) : ''}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => void load()}
            style={styles.primaryButton}>
            <Text style={styles.primaryButtonText}>{t('bookings.shell.tryAgain')}</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const canCancel = ['pending', 'confirmed'].includes(booking.status);
  const hasActivePayment = payments.some((payment) =>
    ['pending', 'authorized'].includes(payment.status),
  );
  const hasSucceededPayment = payments.some(
    (payment) => payment.status === 'succeeded',
  );
  const hasReviewablePayment = payments.some((payment) =>
    ['failed', 'cancelled', 'refunded'].includes(payment.status),
  );

  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <View style={styles.header}>
        <Pressable
          accessibilityLabel={t('bookings.customerDetail.backToBookings')}
          accessibilityRole="button"
          disabled={cancelling}
          onPress={goBack}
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
            onRefresh={refresh}
            refreshing={refreshing}
            tintColor={colors.primary}
          />
        }
        showsVerticalScrollIndicator={false}>
        {cancelSucceeded ? (
          <Text style={styles.successBanner}>
            {t('bookings.customerDetail.cancelSucceeded')}
          </Text>
        ) : null}
        {refreshError ? (
          <Text style={styles.errorBanner}>{userMessageText(refreshError)}</Text>
        ) : null}

        <BookingSummaryCard
          booking={booking}
          counterpartyName={provider?.businessName || t('bookings.card.serviceProvider')}
          title={request?.rawQuery || t('bookings.card.serviceBooking')}
        />

        {booking.status === 'completed' && booking.customerId === userId && <BookingReviewForm key={booking.id} bookingId={booking.id} providerId={booking.providerId} verificationStatus={provider?.verificationStatus} />}

        {booking.status === 'pending' ? (
          <View style={styles.pendingBanner}>
            <MaterialIcons color={colors.accent} name="schedule" size={20} />
            <Text style={styles.pendingText}>
              {t('bookings.detail.awaitingConfirmation')}
            </Text>
          </View>
        ) : null}

        <BookingInformationSection booking={booking} location={location} quote={quote}>
          {request ? (
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                router.push({
                  pathname: '/request-detail',
                  params: { requestId: booking.serviceRequestId },
                })
              }
              style={({ pressed }) => [
                styles.secondaryButton,
                pressed && styles.pressed,
              ]}>
              <Text style={styles.secondaryButtonText}>{t('bookings.detail.viewRequest')}</Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/messages', params: { providerId: booking.providerId, bookingId: booking.id } })}
            style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}>
            <MaterialIcons color={colors.primary} name="chat-bubble-outline" size={20} />
            <Text style={styles.secondaryButtonText}>{t('bookings.customerDetail.messageProvider')}</Text>
          </Pressable>
        </BookingInformationSection>

        <PaymentSection
          canPay={
            booking.customerId === userId &&
            booking.status === 'confirmed' &&
            !hasSucceededPayment &&
            (payments.length === 0 ||
              hasActivePayment ||
              hasReviewablePayment) &&
            !paymentsLoading &&
            !paymentsUnavailable
          }
          loading={paymentsLoading}
          onPay={() => void startPayment()}
          payments={payments}
          resumeExisting={hasReviewablePayment}
          submitting={paymentSubmitting}
          unavailable={paymentsUnavailable}
        />

        {extrasFailed ? (
          <View style={styles.extraErrorCard}>
            <Text style={styles.extraErrorText}>{t('bookings.detail.extrasFailed')}</Text>
            <Pressable
              accessibilityRole="button"
              disabled={refreshing || cancelling}
              onPress={() => void refresh()}>
              <Text style={styles.retryLink}>{t('bookings.detail.retryExtras')}</Text>
            </Pressable>
          </View>
        ) : null}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t('bookings.detail.manageTitle')}</Text>
          <View style={styles.card}>
            {actionError ? (
              <Text style={styles.errorBanner}>{actionErrorText(actionError)}</Text>
            ) : null}
            {canCancel ? (
              <Pressable
                accessibilityRole="button"
                disabled={cancelling || refreshing}
                onPress={confirmCancel}
                style={({ pressed }) => [
                  styles.cancelButton,
                  (pressed || cancelling) && styles.pressed,
                ]}>
                {cancelling ? (
                  <ActivityIndicator color={colors.error} size="small" />
                ) : null}
                <Text style={styles.cancelButtonText}>
                  {cancelling
                    ? t('bookings.customerDetail.cancelling')
                    : t('bookings.customerDetail.cancelBooking')}
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              disabled={cancelling || refreshing}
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
                  ? t('bookings.customerDetail.refreshing')
                  : t('bookings.detail.refreshStatus')}
              </Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
