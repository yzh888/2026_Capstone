import { BookingReviewForm } from '@/src/components/ratings/Ratings';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useStripe } from '@stripe/stripe-react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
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
import { ApiError } from '@/src/api/client';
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
import { customerBookingDetailStyles as styles } from '@/src/styles';
import { colors } from '@/src/theme';
import type { Booking } from '@/src/types/bookings';
import type { ProviderProfile } from '@/src/types/marketplace';
import type { Payment, PaymentStatus } from '@/src/types/payments';
import type { Location, Quote, ServiceRequest } from '@/src/types/serviceRequests';

interface CustomerBookingDetailScreenProps {
  bottomContentInset?: number;
}

const STRIPE_PUBLISHABLE_KEY =
  process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY?.trim() || '';

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function bookingError(error: unknown) {
  if (error instanceof ApiError) {
    const messages: Record<string, string> = {
      BOOKING_NOT_FOUND: 'This booking could not be found.',
      INVALID_STATUS_TRANSITION:
        'The booking status changed or cancellation is no longer available.',
      FORBIDDEN: 'This booking is not available in your customer account.',
    };
    if (messages[error.code]) return messages[error.code];
    if (error.status === 401) return 'Your session expired. Sign in again.';
    if (error.status === 404) return 'This booking is no longer available.';
    if (error.status === 429) return 'Too many requests. Please wait before trying again.';
  }
  return 'Unable to complete this request. Check your connection and try again.';
}

function paymentError(error: unknown) {
  if (error instanceof ApiError) {
    const messages: Record<string, string> = {
      BOOKING_ALREADY_PAID: 'This booking has already been paid.',
      BOOKING_CANCELLED: 'A cancelled booking cannot be paid.',
      BOOKING_PRICE_MISSING: 'This booking does not have an amount available to pay.',
      PAYMENT_NOT_FOUND: 'The payment record is no longer available.',
      STRIPE_NOT_CONFIGURED: 'The payment service is not configured.',
    };
    if (messages[error.code]) return messages[error.code];
    if (error.status === 401) return 'Your session expired. Sign in again.';
    if (error.status === 409) return error.message;
    if (error.status === 429) return 'Too many requests. Please wait before trying again.';
  }
  if (error instanceof Error && error.message) return error.message;
  return 'Unable to start the payment. Check your connection and try again.';
}

const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  pending: 'Pending',
  authorized: 'Authorized',
  succeeded: 'Paid',
  failed: 'Failed',
  refunded: 'Refunded',
  cancelled: 'Cancelled',
};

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
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const currentPayment = relevantPayment(payments);
  const hasActivePayment = payments.some((payment) =>
    ['pending', 'authorized'].includes(payment.status),
  );

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Payment</Text>
      <View style={styles.card}>
        {loading ? (
          <View style={styles.infoRow}>
            <ActivityIndicator color={colors.primary} size="small" />
            <Text style={styles.infoValue}>Checking payment status…</Text>
          </View>
        ) : unavailable ? (
          <Text style={styles.errorBanner}>
            Payment information is temporarily unavailable. Pull down to try again.
          </Text>
        ) : (
          <>
            <View style={styles.summaryTopRow}>
              <View style={styles.infoCopy}>
                <Text style={styles.infoLabel}>Current status</Text>
                {!currentPayment ? (
                  <Text style={styles.infoValue}>Unpaid</Text>
                ) : null}
              </View>
              {currentPayment ? (
                <View
                  style={[
                    styles.statusBadge,
                    paymentStatusTone(currentPayment.status),
                  ]}>
                  <Text style={styles.statusText}>
                    {PAYMENT_STATUS_LABELS[currentPayment.status]}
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
                    <Text style={styles.infoLabel}>Payment amount</Text>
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
                      <Text style={styles.infoLabel}>Paid at</Text>
                      <Text style={styles.infoValue}>
                        {formatBookingDateTime(currentPayment.paidAt)}
                      </Text>
                    </View>
                  </View>
                ) : null}

              </>
            ) : (
              <Text style={styles.stateCopy}>
                No Stripe payment records are available for this booking.
              </Text>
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
                    ? 'Preparing payment…'
                    : resumeExisting
                      ? 'Review payment'
                      : hasActivePayment
                      ? 'Check payment status'
                      : 'Pay now'}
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
                    <Text style={styles.infoLabel}>Payment history</Text>
                    <Text style={styles.stateCopy}>
                      {payments.length} {payments.length === 1 ? 'transaction' : 'transactions'}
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
                              {payment.paidAt ? 'Paid' : 'Created'} ·{' '}
                              {formatBookingDateTime(payment.paidAt || payment.createdAt)}
                            </Text>
                          </View>
                          <View
                            style={[
                              styles.statusBadge,
                              paymentStatusTone(payment.status),
                            ]}>
                            <Text style={styles.statusText}>
                              {PAYMENT_STATUS_LABELS[payment.status]}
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
  const { user } = useAuth();
  const { initPaymentSheet, presentPaymentSheet } = useStripe();
  const userId = user?.id;
  const params = useLocalSearchParams<{
    bookingId?: string | string[];
    paymentRefreshAt?: string | string[];
  }>();
  const bookingId = firstValue(params.bookingId);
  const paymentRefreshAt = firstValue(params.paymentRefreshAt);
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
  const [errorMessage, setErrorMessage] = useState('');
  const [refreshError, setRefreshError] = useState('');
  const [extraError, setExtraError] = useState('');
  const [actionError, setActionError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [paymentSubmitting, setPaymentSubmitting] = useState(false);
  const cancelLock = useRef(false);
  const paymentLock = useRef(false);
  const hasFocused = useRef(false);

  const load = useCallback(
    async (signal?: AbortSignal, initial = true) => {
      if (!bookingId || !userId) {
        setErrorMessage('The booking ID is missing.');
        setScreenStatus('error');
        return false;
      }

      if (initial) {
        setScreenStatus('loading');
        setPaymentsLoading(true);
      }
      setErrorMessage('');
      setRefreshError('');

      try {
        const { booking: nextBooking } = await bookingsApi.get(bookingId, signal);
        if (nextBooking.customerId !== userId) {
          setBooking(null);
          setErrorMessage('This booking is not available in your customer account.');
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
        setExtraError(
          extras.some((result) => result.status === 'rejected')
            ? 'Some additional information could not be loaded. Booking information and permitted actions remain available.'
            : '',
        );
        return true;
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return false;
        const message = bookingError(error);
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
    setActionError('');
    setSuccessMessage('');
    let cancelled = false;
    try {
      const result = await bookingsApi.cancel(booking.id);
      setBooking(result.booking);
      cancelled = true;
    } catch (error) {
      setActionError(`${bookingError(error)} Check the refreshed status before trying again.`);
    } finally {
      await load(undefined, false);
      if (cancelled) setSuccessMessage('Booking cancelled successfully.');
      cancelLock.current = false;
      setCancelling(false);
    }
  }, [booking, load]);

  const confirmCancel = () => {
    if (!booking || cancelling) return;
    Alert.alert(
      'Cancel booking?',
      'The cancelled booking will remain in your history. Booking again requires a new availability check and provider confirmation.',
      [
        { text: 'Keep Booking', style: 'cancel' },
        {
          text: 'Cancel Booking',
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
    setActionError('');
    setSuccessMessage('');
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
        throw new Error(
          'Stripe is not configured in this app. Set EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY and rebuild the development app.',
        );
      }

      const latestBooking = (await bookingsApi.get(booking.id, undefined, true)).booking;
      setBooking(latestBooking);
      if (
        latestBooking.customerId !== userId ||
        latestBooking.status !== 'confirmed'
      ) {
        setActionError('Payment is only available for confirmed bookings.');
        return;
      }

      const latestPayments = stripePaymentsForBooking(
        await paymentsApi.all(undefined, true),
        booking.id,
      );
      setPayments(latestPayments);
      setPaymentsUnavailable(false);

      if (latestPayments.some((payment) => payment.status === 'succeeded')) {
        setActionError('This booking has already been paid.');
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
        throw new Error('The payment service returned an incomplete payment session.');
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
            setActionError(
              recoveredPayments.length > 0
                ? 'The payment could not be prepared. Its status must be checked before another payment can be started.'
                : 'The payment creation result could not be confirmed. Refresh this page before taking any further action.',
            );
          }
        } catch {
          setPaymentsUnavailable(true);
          setActionError(
            'The payment creation result could not be confirmed. Refresh this page before taking any further action.',
          );
        }
      } else {
        setActionError(paymentError(error));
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
          <Text style={styles.stateTitle}>Loading booking…</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (screenStatus === 'error' || !booking) {
    return (
      <SafeAreaView edges={['top']} style={styles.safe}>
        <View style={styles.header}>
          <Pressable
            accessibilityLabel="Back to bookings"
            accessibilityRole="button"
            onPress={() => router.back()}
            style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}>
            <MaterialIcons color={colors.text} name="arrow-back" size={22} />
          </Pressable>
          <Text style={styles.headerTitle}>Booking details</Text>
        </View>
        <View style={styles.centerState}>
          <MaterialIcons color={colors.error} name="error-outline" size={43} />
          <Text style={styles.stateTitle}>Booking unavailable</Text>
          <Text style={styles.stateCopy}>{errorMessage}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => void load()}
            style={styles.primaryButton}>
            <Text style={styles.primaryButtonText}>Try again</Text>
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
          accessibilityLabel="Back to bookings"
          accessibilityRole="button"
          disabled={cancelling}
          onPress={() => router.back()}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}>
          <MaterialIcons color={colors.text} name="arrow-back" size={22} />
        </Pressable>
        <View style={styles.headerCopy}>
          <Text style={styles.headerTitle}>Booking details</Text>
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
        {successMessage ? (
          <Text style={styles.successBanner}>{successMessage}</Text>
        ) : null}
        {refreshError ? <Text style={styles.errorBanner}>{refreshError}</Text> : null}

        <BookingSummaryCard
          booking={booking}
          counterpartyName={provider?.businessName || 'Service provider'}
          title={request?.rawQuery || 'Service booking'}
        />

        {booking.status === 'completed' && booking.customerId === userId && <BookingReviewForm key={booking.id} bookingId={booking.id} providerId={booking.providerId} verificationStatus={provider?.verificationStatus} />}

        {booking.status === 'pending' ? (
          <View style={styles.pendingBanner}>
            <MaterialIcons color={colors.accent} name="schedule" size={20} />
            <Text style={styles.pendingText}>
              Awaiting provider confirmation. Submitting a booking does not confirm it.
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
              <Text style={styles.secondaryButtonText}>View Request</Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/messages', params: { providerId: booking.providerId, bookingId: booking.id } })}
            style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}>
            <MaterialIcons color={colors.primary} name="chat-bubble-outline" size={20} />
            <Text style={styles.secondaryButtonText}>Message Provider</Text>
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

        {extraError ? (
          <View style={styles.extraErrorCard}>
            <Text style={styles.extraErrorText}>{extraError}</Text>
            <Pressable
              accessibilityRole="button"
              disabled={refreshing || cancelling}
              onPress={() => void refresh()}>
              <Text style={styles.retryLink}>Retry additional information</Text>
            </Pressable>
          </View>
        ) : null}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Manage booking</Text>
          <View style={styles.card}>
            {actionError ? <Text style={styles.errorBanner}>{actionError}</Text> : null}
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
                  {cancelling ? 'Cancelling…' : 'Cancel Booking'}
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
                {refreshing ? 'Refreshing…' : 'Refresh Status'}
              </Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
