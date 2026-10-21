import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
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
import { ApiError } from '@/src/api/client';
import { marketplaceApi } from '@/src/api/marketplace';
import { paymentsApi } from '@/src/api/payments';
import { serviceRequestsApi } from '@/src/api/serviceRequests';
import {
  BookingInformationSection,
  BookingSummaryCard,
} from '@/src/components/bookings/BookingDetailsSections';
import { useAuth } from '@/src/context/AuthContext';
import { customerBookingDetailStyles as styles } from '@/src/styles';
import { colors } from '@/src/theme';
import type { Booking, BookingStatus } from '@/src/types/bookings';
import type { Payment, PaymentStatus } from '@/src/types/payments';
import type { Location, Quote } from '@/src/types/serviceRequests';

type ProviderBookingAction = Exclude<BookingStatus, 'pending'>;

interface ProviderBookingDetailScreenProps {
  bottomContentInset?: number;
}

const ACTION_LABELS: Record<ProviderBookingAction, string> = {
  confirmed: 'Confirm booking',
  cancelled: 'Cancel booking',
  in_progress: 'Start service',
  completed: 'Complete service',
};

type ProviderPaymentStatus = PaymentStatus | 'unpaid' | 'unavailable';

const PAYMENT_STATUS_LABELS: Record<ProviderPaymentStatus, string> = {
  unpaid: 'Unpaid',
  unavailable: 'Temporarily unavailable',
  pending: 'Pending',
  authorized: 'Authorized',
  succeeded: 'Paid',
  failed: 'Failed',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
};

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

function goBackToBookings() {
  router.replace({
    pathname: '/(provider)/jobs',
    params: { tab: 'bookings' },
  });
}

function bookingError(error: unknown) {
  if (error instanceof ApiError) {
    const messages: Record<string, string> = {
      BOOKING_NOT_FOUND: 'This booking could not be found.',
      INVALID_STATUS_TRANSITION:
        'The booking status changed or this action is no longer available.',
      PROVIDER_UNAVAILABLE: 'Your availability no longer permits this action.',
      BOOKING_CONFLICT: 'This booking now conflicts with another scheduled booking.',
      FORBIDDEN: 'This booking is not available in your provider account.',
    };
    if (messages[error.code]) return messages[error.code];
    if (error.status === 401) return 'Your session expired. Sign in again.';
    if (error.status === 404) return 'This booking is no longer available.';
    if (error.status === 429) return 'Too many requests. Please wait before trying again.';
  }
  return 'Unable to complete this request. Check your connection and try again.';
}

export default function ProviderBookingDetailScreen({
  bottomContentInset = 0,
}: ProviderBookingDetailScreenProps) {
  const { user } = useAuth();
  const userId = user?.id;
  const params = useLocalSearchParams<{ bookingId?: string | string[] }>();
  const bookingId = firstValue(params.bookingId);
  const [booking, setBooking] = useState<Booking | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [location, setLocation] = useState<Location | null>(null);
  const [paymentStatus, setPaymentStatus] =
    useState<ProviderPaymentStatus>('unpaid');
  const [screenStatus, setScreenStatus] =
    useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [refreshError, setRefreshError] = useState('');
  const [extraError, setExtraError] = useState('');
  const [actionError, setActionError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [activeAction, setActiveAction] = useState<ProviderBookingAction | null>(null);
  const actionLock = useRef(false);

  const load = useCallback(
    async (signal?: AbortSignal, initial = true) => {
      if (!bookingId || !userId) {
        setErrorMessage('The booking ID is missing.');
        setScreenStatus('error');
        return false;
      }

      if (initial) setScreenStatus('loading');
      setErrorMessage('');
      setRefreshError('');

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
          setErrorMessage('This booking is not available in your provider account.');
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
        setExtraError(
          [quoteResult, locationsResult].some(
            (result) => result.status === 'rejected',
          )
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
      setActionError('');
      try {
        const result = await bookingsApi.updateStatus(booking.id, action);
        setBooking(result.booking);
      } catch (error) {
        setActionError(
          `${bookingError(error)} Check the refreshed status before trying again.`,
        );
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
      `${ACTION_LABELS[action]}?`,
      action === 'cancelled'
        ? 'The cancelled booking will remain in your history. Booking again requires a new availability check and provider confirmation.'
        : 'This changes the booking status for both participants.',
      [
        { text: 'Keep current status', style: 'cancel' },
        {
          text: `Yes, ${ACTION_LABELS[action].toLowerCase()}`,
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
            accessibilityLabel="Back to provider bookings"
            accessibilityRole="button"
            onPress={goBackToBookings}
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

  const actions = providerActions(booking.status);
  const busy = activeAction !== null;

  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <View style={styles.header}>
        <Pressable
          accessibilityLabel="Back to provider bookings"
          accessibilityRole="button"
          disabled={busy}
          onPress={goBackToBookings}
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
            enabled={!busy}
            onRefresh={refresh}
            refreshing={refreshing}
            tintColor={colors.primary}
          />
        }
        showsVerticalScrollIndicator={false}>
        {refreshError ? <Text style={styles.errorBanner}>{refreshError}</Text> : null}

        <BookingSummaryCard
          booking={booking}
          counterpartyName="Customer"
          title="Service booking"
        />

        {booking.status === 'pending' ? (
          <View style={styles.pendingBanner}>
            <MaterialIcons color={colors.accent} name="schedule" size={20} />
            <Text style={styles.pendingText}>
              Awaiting provider confirmation. Submitting a booking does not confirm it.
            </Text>
          </View>
        ) : null}

        <BookingInformationSection booking={booking} location={location} quote={quote}>
          <View style={styles.quoteNote}>
            <View style={styles.summaryTopRow}>
              <Text style={styles.infoLabel}>Payment status</Text>
              <View
                style={[
                  styles.statusBadge,
                  paymentStatusTone(paymentStatus),
                ]}>
                <Text style={styles.statusText}>
                  {PAYMENT_STATUS_LABELS[paymentStatus]}
                </Text>
              </View>
            </View>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/(provider)/messages', params: { providerId: booking.providerId, bookingId: booking.id } })}
            style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}>
            <MaterialIcons color={colors.primary} name="chat-bubble-outline" size={20} />
            <Text style={styles.secondaryButtonText}>Open Conversation</Text>
          </Pressable>
        </BookingInformationSection>

        {extraError ? (
          <View style={styles.extraErrorCard}>
            <Text style={styles.extraErrorText}>{extraError}</Text>
            <Pressable
              accessibilityRole="button"
              disabled={refreshing || busy}
              onPress={() => void refresh()}>
              <Text style={styles.retryLink}>Retry additional information</Text>
            </Pressable>
          </View>
        ) : null}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Manage booking</Text>
          <View style={styles.card}>
            {actionError ? <Text style={styles.errorBanner}>{actionError}</Text> : null}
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
                    {isActive ? 'Saving…' : ACTION_LABELS[action]}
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
                {refreshing ? 'Refreshing…' : 'Refresh Status'}
              </Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
