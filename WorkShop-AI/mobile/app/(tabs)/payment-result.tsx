import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useStripe } from '@stripe/stripe-react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  AppState,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { formatLocale } from '@/src/i18n';
import { bookingsApi } from '@/src/api/bookings';
import {
  canRetryStripePayment,
  clearStripePaymentSession,
  getStripePaymentSession,
  paymentsApi,
  presentStripePaymentSession,
} from '@/src/api/payments';
import {
  formatBookingDateTime,
  formatBookingMoney,
} from '@/src/components/bookings/BookingDetailsSections';
import { customerBookingDetailStyles as styles } from '@/src/styles';
import { colors } from '@/src/theme';
import type {
  Payment,
  StripePaymentSheetOutcome,
  SyncStripePaymentResponse,
} from '@/src/types/payments';
import { userMessageText, type UserMessage } from '@/src/utils/errors';
import { paymentResultMessage } from '@/src/utils/paymentMessages';

type ResultState = 'loading' | 'ready' | 'unavailable';

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function paymentBelongsToBooking(
  payment: Payment,
  paymentId: string,
  bookingId: string,
) {
  return (
    payment.id === paymentId &&
    payment.bookingId === bookingId &&
    payment.processor === 'stripe'
  );
}

export default function PaymentResultRoute() {
  const { t } = useTranslation();
  const tabBarHeight = useBottomTabBarHeight();
  const { initPaymentSheet, presentPaymentSheet } = useStripe();
  const params = useLocalSearchParams<{
    bookingId?: string | string[];
    paymentId?: string | string[];
    sheetOutcome?: string | string[];
  }>();
  const bookingId = firstValue(params.bookingId);
  const paymentId = firstValue(params.paymentId);
  const routeSheetOutcome = firstValue(params.sheetOutcome) as
    | StripePaymentSheetOutcome
    | undefined;
  const [state, setState] = useState<ResultState>('loading');
  const [payment, setPayment] = useState<Payment | null>(null);
  const [syncedResult, setSyncedResult] =
    useState<SyncStripePaymentResponse | null>(null);
  // The decline code is kept (not Stripe's text) and translated when shown.
  const [declineCode, setDeclineCode] = useState<string | null>(null);
  const [sheetOutcome, setSheetOutcome] =
    useState<StripePaymentSheetOutcome | undefined>(routeSheetOutcome);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<UserMessage | null>(null);
  const statusLock = useRef(false);
  const retryLock = useRef(false);

  const checkStatus = useCallback(async () => {
    if (!bookingId || !paymentId || statusLock.current) {
      if (!bookingId || !paymentId) {
        setPayment(null);
        setSyncedResult(null);
        setState('unavailable');
      }
      return null;
    }

    statusLock.current = true;
    setState('loading');
    setDeclineCode(null);
    setRetryError(null);
    try {
      const synced = await paymentsApi.syncStripe(paymentId);
      if (!paymentBelongsToBooking(synced.payment, paymentId, bookingId)) {
        throw new Error('The payment does not belong to this booking.');
      }
      setPayment(synced.payment);
      setSyncedResult(synced);
      setDeclineCode(synced.stripe.decline?.code || null);
      setState('ready');
      if (['succeeded', 'cancelled', 'refunded'].includes(synced.payment.status)) {
        clearStripePaymentSession(paymentId);
      }
      return synced;
    } catch {
      try {
        const listed = await paymentsApi.all(undefined, true);
        const matching = listed.find((item) =>
          paymentBelongsToBooking(item, paymentId, bookingId),
        );
        if (!matching) throw new Error('Payment not found.');
        setPayment(matching);
        setSyncedResult(null);
        setState('ready');
        if (['succeeded', 'cancelled', 'refunded'].includes(matching.status)) {
          clearStripePaymentSession(paymentId);
        }
        return null;
      } catch {
        setPayment(null);
        setSyncedResult(null);
        setState('unavailable');
        return null;
      }
    } finally {
      statusLock.current = false;
    }
  }, [bookingId, paymentId]);

  useFocusEffect(
    useCallback(() => {
      void checkStatus();
      const subscription = AppState.addEventListener('change', (nextState) => {
        if (nextState === 'active' && !retryLock.current) void checkStatus();
      });
      return () => subscription.remove();
    }, [checkStatus]),
  );

  const retryPayment = useCallback(async () => {
    if (!bookingId || !paymentId || retryLock.current) return;
    const session = getStripePaymentSession(paymentId, bookingId);
    if (!session || !canRetryStripePayment(session, syncedResult)) return;

    retryLock.current = true;
    setRetrying(true);
    setRetryError(null);
    try {
      const latestBooking = (await bookingsApi.get(bookingId, undefined, true)).booking;
      if (latestBooking.status !== 'confirmed') {
        setRetryError({ key: 'payments.errors.notConfirmed' });
        return;
      }

      const latest = await paymentsApi.syncStripe(paymentId);
      if (!paymentBelongsToBooking(latest.payment, paymentId, bookingId)) {
        throw new Error('The payment does not belong to this booking.');
      }
      setPayment(latest.payment);
      setSyncedResult(latest);
      setDeclineCode(latest.stripe.decline?.code || null);
      if (!canRetryStripePayment(session, latest)) {
        if (['succeeded', 'cancelled', 'refunded'].includes(latest.payment.status)) {
          clearStripePaymentSession(paymentId);
        }
        setRetryError({ key: 'payments.resultScreen.notRetryable' });
        return;
      }

      const outcome = await presentStripePaymentSession(
        session.stripe.clientSecret,
        { initPaymentSheet, presentPaymentSheet },
      );
      setSheetOutcome(outcome);
      const confirmed = await checkStatus();
      if (!confirmed) {
        setRetryError({ key: 'payments.resultScreen.cannotConfirm' });
      }
    } catch {
      const confirmed = await checkStatus();
      if (!confirmed) {
        setRetryError({ key: 'payments.resultScreen.cannotConfirm' });
      }
    } finally {
      retryLock.current = false;
      setRetrying(false);
    }
  }, [
    bookingId,
    checkStatus,
    initPaymentSheet,
    paymentId,
    presentPaymentSheet,
    syncedResult,
  ]);

  const returnToBooking = () => {
    if (!bookingId) {
      router.back();
      return;
    }
    router.replace({
      pathname: '/booking-detail',
      params: { bookingId, paymentRefreshAt: String(Date.now()) },
    });
  };

  if (state === 'loading') {
    return (
      <SafeAreaView edges={['top']} style={styles.safe}>
        <View style={styles.centerState}>
          <ActivityIndicator color={colors.primary} size="large" />
          <Text style={styles.stateTitle}>{t('payments.paymentSection.checking')}</Text>
          <Text style={styles.stateCopy}>{t('payments.resultScreen.checkingText')}</Text>
        </View>
      </SafeAreaView>
    );
  }

  const succeeded = payment?.status === 'succeeded';
  const failed = payment?.status === 'failed' || payment?.status === 'cancelled';
  const processing =
    payment?.status === 'pending' || payment?.status === 'authorized';
  const refunded = payment?.status === 'refunded';
  const session =
    paymentId && bookingId
      ? getStripePaymentSession(paymentId, bookingId)
      : null;
  const canRetry = canRetryStripePayment(session, syncedResult);
  const recoverableSessionEnded =
    !session &&
    syncedResult?.stripe.status === 'requires_payment_method' &&
    Boolean(payment && ['pending', 'failed'].includes(payment.status));
  const primaryAction = canRetry
    ? 'retry'
    : state === 'unavailable' || processing || payment?.status === 'failed'
      ? 'check'
      : 'return';
  const iconName = succeeded
    ? 'check-circle'
    : failed
      ? 'error-outline'
      : state === 'unavailable'
        ? 'help-outline'
        : 'schedule';
  const iconColor = succeeded
    ? colors.primary
    : failed
      ? colors.error
      : colors.accent;
  const title = succeeded
    ? t('payments.resultScreen.succeededTitle')
    : failed
      ? t('payments.result.notCompleted')
      : refunded
        ? t('payments.resultScreen.refundedTitle')
        : state === 'unavailable'
          ? t('payments.resultScreen.unavailableTitle')
          : t('payments.result.processing');

  const message = userMessageText(
    paymentResultMessage({
      status: payment?.status,
      unavailable: state === 'unavailable',
      declineCode,
      sheetOutcome,
    }),
  );

  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <View style={styles.header}>
        <Pressable
          accessibilityLabel={t('bookings.detail.returnToDetails')}
          accessibilityRole="button"
          onPress={returnToBooking}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}>
          <MaterialIcons color={colors.text} name="arrow-back" size={22} />
        </Pressable>
        <View style={styles.headerCopy}>
          <Text style={styles.headerTitle}>{t('payments.resultScreen.title')}</Text>
        </View>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: tabBarHeight + 32 },
        ]}
        showsVerticalScrollIndicator={false}>
        <View style={styles.summaryCard}>
          <View style={styles.headerCopy}>
            <MaterialIcons color={iconColor} name={iconName} size={48} />
            <Text style={styles.stateTitle}>{title}</Text>
            <Text style={styles.stateCopy}>{message}</Text>
          </View>
        </View>

        {payment ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{t('payments.resultScreen.information')}</Text>
            <View style={styles.card}>
              <View style={styles.infoRow}>
                <View style={styles.infoIcon}>
                  <MaterialIcons color={colors.primary} name="payments" size={19} />
                </View>
                <View style={styles.infoCopy}>
                  <Text style={styles.infoLabel}>{t('bookings.card.amount').toLocaleUpperCase(formatLocale())}</Text>
                  <Text style={styles.infoValue}>
                    {formatBookingMoney(payment.amountMinor, payment.currency)}{' '}
                    ({payment.currency})
                  </Text>
                </View>
              </View>
              {payment.paidAt ? (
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
                      {formatBookingDateTime(payment.paidAt)}
                    </Text>
                  </View>
                </View>
              ) : null}
            </View>
          </View>
        ) : null}

        {recoverableSessionEnded ? (
          <Text style={styles.errorBanner}>{t('payments.resultScreen.sessionEnded')}</Text>
        ) : null}

        {retryError ? (
          <Text style={styles.errorBanner}>{userMessageText(retryError)}</Text>
        ) : null}

        <Pressable
          accessibilityRole="button"
          disabled={retrying}
          onPress={() => {
            if (primaryAction === 'retry') {
              void retryPayment();
            } else if (primaryAction === 'check') {
              void checkStatus();
            } else {
              returnToBooking();
            }
          }}
          style={({ pressed }) => [
            styles.primaryButton,
            (pressed || retrying) && styles.pressed,
          ]}>
          {retrying ? (
            <ActivityIndicator color={colors.white} size="small" />
          ) : null}
          <Text style={styles.primaryButtonText}>
            {primaryAction === 'retry'
              ? retrying
                ? t('payments.paymentSection.preparing')
                : t('bookings.shell.tryAgain')
              : primaryAction === 'check'
                ? t('payments.paymentSection.check')
                : t('bookings.detail.returnToDetails')}
          </Text>
        </Pressable>

        {primaryAction !== 'return' ? (
          <Pressable
            accessibilityRole="button"
            disabled={retrying}
            onPress={returnToBooking}
            style={({ pressed }) => [
              styles.secondaryButton,
              (pressed || retrying) && styles.pressed,
            ]}>
            <Text style={styles.secondaryButtonText}>{t('bookings.detail.returnToDetails')}</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
