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
import { serviceRequestsApi } from '@/src/api/serviceRequests';
import {
  BookingInformationSection,
  BookingSummaryCard,
} from '@/src/components/bookings/BookingDetailsSections';
import { useAuth } from '@/src/context/AuthContext';
import { customerBookingDetailStyles as styles } from '@/src/styles';
import { colors } from '@/src/theme';
import type { Booking } from '@/src/types/bookings';
import type { ProviderProfile } from '@/src/types/marketplace';
import type { Location, Quote, ServiceRequest } from '@/src/types/serviceRequests';

interface CustomerBookingDetailScreenProps {
  bottomContentInset?: number;
}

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

export default function CustomerBookingDetailScreen({
  bottomContentInset = 0,
}: CustomerBookingDetailScreenProps) {
  const { user } = useAuth();
  const userId = user?.id;
  const params = useLocalSearchParams<{ bookingId?: string | string[] }>();
  const bookingId = firstValue(params.bookingId);
  const [booking, setBooking] = useState<Booking | null>(null);
  const [request, setRequest] = useState<ServiceRequest | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [provider, setProvider] = useState<ProviderProfile | null>(null);
  const [location, setLocation] = useState<Location | null>(null);
  const [screenStatus, setScreenStatus] =
    useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [refreshError, setRefreshError] = useState('');
  const [extraError, setExtraError] = useState('');
  const [actionError, setActionError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const cancelLock = useRef(false);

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
        ]);
        if (signal?.aborted) return false;

        const [requestResult, quoteResult, providerResult, locationsResult] = extras;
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
  }, [load]);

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
