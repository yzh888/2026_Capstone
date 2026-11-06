import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { bookingsApi, findActiveBooking } from '@/src/api/bookings';
import { ApiError } from '@/src/api/client';
import { marketplaceApi } from '@/src/api/marketplace';
import { serviceRequestsApi } from '@/src/api/serviceRequests';
import { supportApi } from '@/src/api/support';
import {
  formatDateTime,
  formatLocation,
  formatMoney,
  formatSchedule,
  RequestInfoRow,
  requestLabelStyles,
  RequestOverviewSection,
  RequestScheduleLocationSection,
  RequestSummaryCard,
} from '@/src/components/requests/RequestDetailsSections';
import { useAuth } from '@/src/context/AuthContext';
import { useSupport } from '@/src/context/SupportContext';
import { usePricingCapability } from '@/src/hooks/usePricingCapability';
import i18n, { formatLocale } from '@/src/i18n';
import {
  hasPendingBookingAttempt,
  setPendingBookingAttempt,
} from '@/src/storage/bookingAttemptStorage';
import { customerRequestDetailStyles as styles, supportStyles } from '@/src/styles';
import { colors, spacing } from '@/src/theme';
import type { Booking } from '@/src/types/bookings';
import type { ProviderProfile, Service } from '@/src/types/marketplace';
import type { Category } from '@/src/types/search';
import type {
  Location,
  Quote,
  ServiceRequest,
} from '@/src/types/serviceRequests';
import {
  TranslatableError,
  userMessageText,
  type UserMessage,
} from '@/src/utils/errors';
import { declineNoteText, quoteStatusLabel } from '@/src/utils/requestLabels';
import { deviceTimezone } from '@/src/utils/timezone';
import { canOfferPricingHandoff, pricingHandoffRoute } from '@/src/utils/pricingHandoff';

const DEVICE_TIMEZONE = deviceTimezone();

type CustomerQuoteAction = 'accepted' | 'rejected';

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

// A booking at the quoted time is confirmed straight away and can be paid;
// any other booking still waits for the provider.
function bookingCreatedMessage(booking: { status: string }) {
  return { key: booking.status === 'confirmed' ? 'requests.detail.bookingConfirmed' : 'requests.detail.bookingCreated' };
}

function bookingTimes(quote: Quote, request: ServiceRequest) {
  const useProposedTime = Boolean(quote.proposedStartAt && quote.proposedEndAt);
  const startValue = useProposedTime
    ? quote.proposedStartAt
    : request.preferredStartAt;
  const endValue = useProposedTime ? quote.proposedEndAt : request.preferredEndAt;

  if (!startValue || !endValue) {
    throw new TranslatableError('requests.detail.bookingErrors.timesRequired');
  }

  const startsAt = new Date(startValue);
  const endsAt = new Date(endValue);
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
    throw new TranslatableError('requests.detail.bookingErrors.scheduleInvalid');
  }
  if (startsAt.getTime() <= Date.now()) {
    throw new TranslatableError('requests.detail.bookingErrors.startInPast');
  }
  if (endsAt <= startsAt) {
    throw new TranslatableError('requests.detail.bookingErrors.endBeforeStart');
  }

  return { startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() };
}

const BOOKING_ERROR_KEYS: Record<string, string> = {
  QUOTE_NOT_ACCEPTED: 'requests.detail.bookingErrors.quoteNotAccepted',
  BOOKING_EXISTS: 'requests.detail.bookingErrors.bookingExists',
  PROVIDER_UNAVAILABLE: 'requests.detail.bookingErrors.providerUnavailable',
  BOOKING_CONFLICT: 'requests.detail.bookingErrors.bookingConflict',
  INVALID_LOCATION: 'requests.detail.bookingErrors.invalidLocation',
  FORBIDDEN: 'requests.detail.bookingErrors.forbidden',
};

function bookingError(error: unknown): UserMessage {
  if (error instanceof ApiError) {
    const key = BOOKING_ERROR_KEYS[error.code];
    return key ? { key } : { error };
  }
  if (error instanceof TranslatableError) return { error };
  return { key: 'requests.detail.bookingErrors.unknown' };
}

// API errors keep the server message (translated in Turkish); anything else uses the screen's own message.
function apiOrFallback(error: unknown, fallbackKey: string): UserMessage {
  return error instanceof ApiError ? { error } : { key: fallbackKey };
}

function isUncertainBookingResult(error: unknown) {
  return !(error instanceof ApiError) || error.status === null || error.status >= 500;
}

export default function RequestDetailRoute() {
  const { t } = useTranslation();
  const tabBarHeight = useBottomTabBarHeight();
  const { user } = useAuth();
  const { conversations } = useSupport();
  const pricingCapability = usePricingCapability();
  const params = useLocalSearchParams<{
    created?: string | string[];
    requestId?: string | string[];
    fromNotifications?: string | string[];
    notificationsReturnTo?: string | string[];
    notificationsReturnTab?: string | string[];
    activityReturnTab?: string | string[];
  }>();
  const requestId = firstValue(params.requestId);
  const created = firstValue(params.created) === '1';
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
    if (activityReturnTab === 'requests') {
      router.replace({ pathname: '/(tabs)/activity', params: { tab: 'requests' } });
      return;
    }
    router.back();
  };

  const [request, setRequest] = useState<ServiceRequest | null>(null);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [quoteTotal, setQuoteTotal] = useState(0);
  const [category, setCategory] = useState<Category | null>(null);
  const [location, setLocation] = useState<Location | null>(null);
  const [providers, setProviders] = useState(new Map<string, ProviderProfile>());
  const [service, setService] = useState<Service | null>(null);
  const [screenStatus, setScreenStatus] =
    useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState<UserMessage | null>(null);
  const [successMessage, setSuccessMessage] = useState<UserMessage | null>(
    created ? { key: 'requests.detail.submittedSuccess' } : null,
  );
  const [refreshing, setRefreshing] = useState(false);
  const [closing, setClosing] = useState(false);
  const [quoteAction, setQuoteAction] = useState<{
    quoteId: string;
    status: CustomerQuoteAction;
  } | null>(null);
  const quoteActionLock = useRef(false);
  const [existingBooking, setExistingBooking] = useState<Booking | null>(null);
  const [bookingCheckStatus, setBookingCheckStatus] =
    useState<'idle' | 'checking' | 'ready' | 'error'>('idle');
  const [bookingBusy, setBookingBusy] =
    useState<'creating' | 'reconciling' | null>(null);
  const [bookingErrorMessage, setBookingErrorMessage] = useState<UserMessage | null>(null);
  const [unresolvedBookingAttempt, setUnresolvedBookingAttempt] = useState(false);
  const bookingActionLock = useRef(false);
  const [referenceMessage, setReferenceMessage] = useState('');
  const [referenceBusy, setReferenceBusy] = useState(false);
  const [referenceError, setReferenceError] = useState<UserMessage | null>(null);
  const [informationReplyBusy, setInformationReplyBusy] = useState(false);
  const [informationReplyError, setInformationReplyError] = useState<UserMessage | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal, showLoading = true) => {
      if (!requestId) {
        setErrorMessage({ key: 'requests.detail.missingId' });
        setScreenStatus('error');
        return false;
      }

      if (showLoading) setScreenStatus('loading');
      setErrorMessage(null);

      try {
        const [requestResponse, categoryResponse, locationResponse, quoteResponse] =
          await Promise.all([
            serviceRequestsApi.get(requestId, signal),
            marketplaceApi.categories(signal),
            marketplaceApi.locations(signal),
            serviceRequestsApi.listQuotes(requestId, {
              page: 1,
              limit: 100,
              signal,
            }),
          ]);

        const nextRequest = requestResponse.serviceRequest;
        const providerIds = [
          ...new Set([
            ...(nextRequest.providerId ? [nextRequest.providerId] : []),
            ...quoteResponse.quotes.map((quote) => quote.providerId),
          ]),
        ];
        const providerResponses = await Promise.allSettled(
          providerIds.map((providerId) => marketplaceApi.provider(providerId, signal)),
        );

        let nextService: Service | null = null;
        if (nextRequest.providerId && nextRequest.serviceId) {
          try {
            const serviceResponse = await marketplaceApi.services(
              nextRequest.providerId,
              signal,
            );
            nextService =
              serviceResponse.services.find((item) => item.id === nextRequest.serviceId) ?? null;
          } catch (error) {
            if (error instanceof Error && error.name === 'AbortError') throw error;
          }
        }

        setRequest(nextRequest);
        setQuotes(quoteResponse.quotes);
        setQuoteTotal(quoteResponse.pagination.total);
        setCategory(
          categoryResponse.categories.find((item) => item.id === nextRequest.categoryId) ?? null,
        );
        setLocation(
          locationResponse.locations.find((item) => item.id === nextRequest.locationId) ?? null,
        );
        setProviders(
          new Map(
            providerResponses.flatMap((result) =>
              result.status === 'fulfilled'
                ? [[result.value.provider.id, result.value.provider] as const]
                : [],
            ),
          ),
        );
        setService(nextService);
        setScreenStatus('ready');
        return true;
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return false;
        setErrorMessage(apiOrFallback(error, 'requests.detail.loadFailed'));
        setScreenStatus('error');
        return false;
      }
    },
    [requestId],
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

  const canClose = request
    ? ['open', 'matched', 'quoted'].includes(request.status)
    : false;
  const acceptedQuote = quotes.find((quote) => quote.status === 'accepted');
  const acceptedQuoteExists = Boolean(acceptedQuote);
  const requestAllowsQuoteDecision = request
    ? !['closed', 'cancelled', 'booked'].includes(request.status)
    : false;
  const targetProvider = request?.providerId
    ? providers.get(request.providerId)
    : undefined;
  const canRequestReference = Boolean(request?.providerId)
    && Boolean(request && ['open', 'quoted'].includes(request.status));

  const requestReference = async () => {
    if (!request || referenceBusy) return;
    setReferenceBusy(true);
    setReferenceError(null);
    try {
      await serviceRequestsApi.createReferenceRequest(
        request.id,
        referenceMessage.trim() || undefined,
      );
      router.push({ pathname: '/activity', params: { tab: 'references', scope: 'sent' } });
    } catch (error) {
      setReferenceError(apiOrFallback(error, 'requests.detail.referenceFailed'));
    } finally {
      setReferenceBusy(false);
    }
  };

  const openInformationConversation = async () => {
    if (!request?.providerId || !user || informationReplyBusy) return;
    setInformationReplyBusy(true);
    setInformationReplyError(null);
    try {
      const loaded = conversations.find((item) => item.customerId === user.id
        && item.providerId === request.providerId
        && item.serviceRequestId === request.id
        && item.bookingId == null);
      const conversation = loaded ?? (await supportApi.allConversations()).find((item) =>
        item.customerId === user.id
        && item.providerId === request.providerId
        && item.serviceRequestId === request.id
        && item.bookingId == null);
      if (!conversation) throw new TranslatableError('requests.customerDetail.conversationUnavailable');
      router.push({ pathname: '/messages', params: { conversationId: conversation.id } });
    } catch (error) {
      setInformationReplyError(
        error instanceof ApiError || error instanceof TranslatableError
          ? { error }
          : { key: 'requests.detail.conversationFailed' },
      );
    } finally {
      setInformationReplyBusy(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();

    if (!acceptedQuote || !request || !user) {
      setExistingBooking(null);
      setBookingCheckStatus('idle');
      setBookingErrorMessage(null);
      setUnresolvedBookingAttempt(false);
      return () => controller.abort();
    }

    setBookingCheckStatus('checking');
    setBookingErrorMessage(null);
    void Promise.all([
      bookingsApi.all(controller.signal),
      hasPendingBookingAttempt(user.id, acceptedQuote.id),
    ])
      .then(async ([bookings, pending]) => {
        if (controller.signal.aborted) return;
        const existing = findActiveBooking(
          bookings,
          user.id,
          request.id,
          acceptedQuote.id,
        );
        setExistingBooking(existing ?? null);
        setUnresolvedBookingAttempt(pending && !existing);
        if (existing && pending) {
          await setPendingBookingAttempt(user.id, acceptedQuote.id, false);
        }
        if (!controller.signal.aborted) setBookingCheckStatus('ready');
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setBookingCheckStatus('error');
        setBookingErrorMessage(bookingError(error));
      });

    return () => controller.abort();
  }, [acceptedQuote, request, user]);

  const reconcileBooking = useCallback(async () => {
    if (!acceptedQuote || !request || !user || bookingActionLock.current) return;

    bookingActionLock.current = true;
    setBookingBusy('reconciling');
    setBookingErrorMessage(null);
    try {
      const bookings = await bookingsApi.all();
      const existing = findActiveBooking(
        bookings,
        user.id,
        request.id,
        acceptedQuote.id,
      );
      if (existing) {
        await setPendingBookingAttempt(user.id, acceptedQuote.id, false);
        setExistingBooking(existing);
        setUnresolvedBookingAttempt(false);
        setBookingCheckStatus('ready');
        setSuccessMessage(bookingCreatedMessage(existing));
      } else {
        await setPendingBookingAttempt(user.id, acceptedQuote.id, false);
        setUnresolvedBookingAttempt(false);
        setBookingCheckStatus('ready');
        setBookingErrorMessage({ key: 'requests.detail.noExistingBooking' });
      }
    } catch (error) {
      setBookingCheckStatus('error');
      setBookingErrorMessage(bookingError(error));
    } finally {
      bookingActionLock.current = false;
      setBookingBusy(null);
    }
  }, [acceptedQuote, request, user]);

  const createBooking = useCallback(async (quoteOverride?: Quote) => {
    const bookingQuote = quoteOverride ?? acceptedQuote;
    if (
      !bookingQuote ||
      !request ||
      !user ||
      existingBooking ||
      unresolvedBookingAttempt ||
      bookingActionLock.current
    ) {
      return;
    }

    bookingActionLock.current = true;
    setBookingBusy('creating');
    setBookingErrorMessage(null);
    setSuccessMessage(null);
    let sent = false;

    try {
      const [quoteResponse, requestResponse, bookings] = await Promise.all([
        serviceRequestsApi.getQuote(bookingQuote.id),
        serviceRequestsApi.get(request.id),
        bookingsApi.all(),
      ]);
      const latestQuote = quoteResponse.quote;
      const latestRequest = requestResponse.serviceRequest;
      const existing = findActiveBooking(
        bookings,
        user.id,
        latestRequest.id,
        latestQuote.id,
      );

      if (existing) {
        await setPendingBookingAttempt(user.id, latestQuote.id, false);
        setExistingBooking(existing);
        setBookingCheckStatus('ready');
        setSuccessMessage({ key: 'requests.detail.bookingAlreadyExists' });
        return;
      }

      if (
        latestQuote.serviceRequestId !== latestRequest.id ||
        latestRequest.customerId !== user.id ||
        latestQuote.status !== 'accepted' ||
        ['closed', 'cancelled'].includes(latestRequest.status)
      ) {
        setBookingErrorMessage({ key: 'requests.detail.notEligible' });
        await load(undefined, false);
        return;
      }

      const times = bookingTimes(latestQuote, latestRequest);
      await setPendingBookingAttempt(user.id, latestQuote.id, true);
      setUnresolvedBookingAttempt(true);
      sent = true;
      const result = await bookingsApi.create({
        quoteId: latestQuote.id,
        locationId: latestRequest.locationId,
        ...times,
      });

      await setPendingBookingAttempt(user.id, latestQuote.id, false);
      setUnresolvedBookingAttempt(false);
      setExistingBooking(result.booking);
      setBookingCheckStatus('ready');
      await load(undefined, false);
      setSuccessMessage(bookingCreatedMessage(result.booking));
    } catch (error) {
      const shouldReconcile =
        sent &&
        (isUncertainBookingResult(error) ||
          (error instanceof ApiError && error.code === 'BOOKING_EXISTS'));

      if (shouldReconcile) {
        setBookingBusy('reconciling');
        try {
          const bookings = await bookingsApi.all();
          const existing = findActiveBooking(
            bookings,
            user.id,
            request.id,
            bookingQuote.id,
          );
          if (existing) {
            await setPendingBookingAttempt(user.id, bookingQuote.id, false);
            setUnresolvedBookingAttempt(false);
            setExistingBooking(existing);
            setBookingCheckStatus('ready');
            await load(undefined, false);
            setSuccessMessage(bookingCreatedMessage(existing));
          } else {
            setBookingErrorMessage({ key: 'requests.detail.uncertain' });
          }
        } catch {
          setBookingErrorMessage({ key: 'requests.detail.uncertain' });
        }
      } else {
        if (sent) {
          await setPendingBookingAttempt(user.id, bookingQuote.id, false);
          setUnresolvedBookingAttempt(false);
        }
        setBookingErrorMessage(bookingError(error));
      }
    } finally {
      bookingActionLock.current = false;
      setBookingBusy(null);
    }
  }, [
    acceptedQuote,
    existingBooking,
    load,
    request,
    unresolvedBookingAttempt,
    user,
  ]);

  const confirmBooking = useCallback((quote: Quote) => {
    if (!request || bookingActionLock.current) return;

    try {
      const times = bookingTimes(quote, request);
      Alert.alert(
        i18n.t('requests.detail.createBookingTitle'),
        `${formatMoney(quote.amountMinor, quote.currency)}\n${formatSchedule(times.startsAt, times.endsAt)}\n${formatLocation(location)}`,
        [
          { text: i18n.t('requests.detail.cancel'), style: 'cancel' },
          { text: i18n.t('requests.detail.createBooking'), onPress: () => void createBooking(quote) },
        ],
      );
    } catch (error) {
      setBookingErrorMessage(bookingError(error));
    }
  }, [createBooking, location, request]);

  const decideQuote = useCallback(
    async (quote: Quote, status: CustomerQuoteAction) => {
      if (quoteActionLock.current) return;

      quoteActionLock.current = true;

      setQuoteAction({ quoteId: quote.id, status });
      setErrorMessage(null);
      setSuccessMessage(null);

      try {
        const updated = await serviceRequestsApi.updateQuote(quote.id, status);
        const refreshed = await load(undefined, false);
        if (refreshed) {
          setSuccessMessage({
            key: status === 'accepted'
              ? 'requests.detail.quoteAccepted'
              : 'requests.customerDetail.quoteRejected',
          });
          if (status === 'accepted') confirmBooking(updated.quote);
        } else {
          setErrorMessage({
            key: status === 'accepted'
              ? 'requests.detail.acceptedReloadFailed'
              : 'requests.detail.rejectedReloadFailed',
          });
        }
      } catch (error) {
        const actionError = apiOrFallback(
          error,
          status === 'accepted' ? 'requests.detail.acceptFailed' : 'requests.detail.rejectFailed',
        );

        if (error instanceof ApiError && [403, 404, 409].includes(error.status ?? 0)) {
          await load(undefined, false);
        }
        setErrorMessage(actionError);
      } finally {
        quoteActionLock.current = false;
        setQuoteAction(null);
      }
    },
    [confirmBooking, load],
  );

  const confirmQuoteDecision = (quote: Quote, status: CustomerQuoteAction) => {
    if (quoteAction) return;
    const accepting = status === 'accepted';
    const providerName = providers.get(quote.providerId)?.businessName
      ?? i18n.t('requests.detail.thisProvider');

    Alert.alert(
      i18n.t(accepting ? 'requests.decision.acceptTitle' : 'requests.decision.rejectTitle'),
      accepting
        ? i18n.t('requests.detail.acceptConfirm', {
          provider: providerName,
          amount: formatMoney(quote.amountMinor, quote.currency),
        })
        : i18n.t('requests.detail.rejectConfirm', { provider: providerName }),
      [
        { text: i18n.t('requests.detail.cancel'), style: 'cancel' },
        {
          text: i18n.t(accepting ? 'requests.decision.acceptQuote' : 'requests.decision.rejectQuote'),
          style: accepting ? 'default' : 'destructive',
          onPress: () => void decideQuote(quote, status),
        },
      ],
    );
  };

  const closeRequest = useCallback(async () => {
    if (!request || closing) return;
    setClosing(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      await serviceRequestsApi.update(request.id, { status: 'closed' });
      const refreshed = await load(undefined, false);
      if (refreshed) setSuccessMessage({ key: 'requests.customerDetail.requestClosed' });
    } catch (error) {
      setErrorMessage(apiOrFallback(error, 'requests.detail.closeFailed'));
    } finally {
      setClosing(false);
    }
  }, [closing, load, request]);

  const confirmClose = () => {
    Alert.alert(
      i18n.t('requests.detail.closeTitle'),
      i18n.t('requests.detail.closeBody'),
      [
        { text: i18n.t('requests.detail.cancel'), style: 'cancel' },
        {
          text: i18n.t('requests.customerDetail.closeRequest'),
          style: 'destructive',
          onPress: () => void closeRequest(),
        },
      ],
    );
  };

  const reference = useMemo(
    () => (request ? `#${request.id.slice(0, 8).toUpperCase()}` : ''),
    [request],
  );

  if (screenStatus === 'loading') {
    return (
      <SafeAreaView edges={['top']} style={styles.safe}>
        <View style={styles.stateContainer}>
          <ActivityIndicator color={colors.primary} size="large" />
          <Text style={styles.stateTitle}>{t('requests.customerDetail.loading')}</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (screenStatus === 'error' || !request) {
    return (
      <SafeAreaView edges={['top']} style={styles.safe}>
        <View style={styles.errorHeader}>
          <Pressable
            accessibilityLabel={t('requests.shared.goBack')}
            hitSlop={12}
            onPress={goBack}
            style={styles.backButton}>
            <MaterialIcons color={colors.text} name="arrow-back" size={25} />
          </Pressable>
        </View>
        <View style={styles.stateContainer}>
          <MaterialIcons color={colors.error} name="error-outline" size={44} />
          <Text style={styles.stateTitle}>{t('requests.shared.requestUnavailable')}</Text>
          <Text style={styles.stateCopy}>{errorMessage ? userMessageText(errorMessage) : ''}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => void load()}
            style={styles.retryButton}>
            <Text style={styles.retryButtonText}>{t('requests.shared.tryAgain')}</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <View style={styles.header}>
        <Pressable
          accessibilityLabel={t('requests.shared.goBack')}
          hitSlop={12}
          onPress={goBack}
          style={styles.backButton}>
          <MaterialIcons color={colors.text} name="arrow-back" size={25} />
        </Pressable>
        <View style={styles.headerCopy}>
          <Text style={styles.headerTitle}>{t('requests.shared.requestDetails')}</Text>
          <Text style={styles.reference}>{reference}</Text>
        </View>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: tabBarHeight + spacing.xl },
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
          <Text style={styles.successBanner}>{userMessageText(successMessage)}</Text>
        ) : null}
        {errorMessage ? <Text style={styles.errorBanner}>{userMessageText(errorMessage)}</Text> : null}

        <RequestSummaryCard categoryName={category?.name} request={request} />

        {request.providerResponseStatus === 'declined' ? <View style={styles.section}><Text style={styles.sectionTitle}>{t('requests.customerDetail.declinedTitle')}</Text><View style={styles.card}><Text style={styles.cardCopy}>{declineNoteText(request) || t('requests.customerDetail.declinedDefault')}</Text><Text style={styles.sectionHint}>{t('requests.customerDetail.readOnly')}</Text><Pressable accessibilityRole="button" onPress={() => router.push('/search')} style={styles.retryButton}><Text style={styles.retryButtonText}>{t('requests.customerDetail.createNewRequest')}</Text></Pressable></View></View> : null}

        {request.providerResponseStatus === 'needs_information' ? <View style={styles.section}><Text style={styles.sectionTitle}>{t('requests.customerDetail.informationRequestedTitle')}</Text><View style={styles.card}><Text style={styles.cardCopy}>{t('requests.customerDetail.informationRequestedBody')}</Text>{informationReplyError ? <Text style={styles.bookingErrorText}>{userMessageText(informationReplyError)}</Text> : null}<Pressable accessibilityRole="button" disabled={informationReplyBusy} onPress={() => void openInformationConversation()} style={styles.createBookingButton}>{informationReplyBusy ? <ActivityIndicator color={colors.white} size="small" /> : <Text style={styles.createBookingButtonText}>{informationReplyError ? t('requests.shared.tryAgain') : t('requests.customerDetail.replyInMessages')}</Text>}</Pressable></View></View> : null}

        <RequestOverviewSection categoryName={category?.name} request={request} />

        {service ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{t('requests.detail.service')}</Text>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>{service.title}</Text>
              <Text style={styles.cardCopy}>{service.description}</Text>
              <View style={styles.inlineMeta}>
                <Text style={styles.infoLabel}>{t('requests.shared.listedPrice').toLocaleUpperCase(formatLocale())}</Text>
                <Text style={styles.price}>
                  {formatMoney(service.priceMinor, service.currency)}
                </Text>
              </View>
            </View>
          </View>
        ) : null}

        <RequestScheduleLocationSection location={location} request={request} />

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t('requests.detail.provider')}</Text>
          <View style={styles.card}>
            {targetProvider ? (
              <><View style={styles.providerRow}>
                <View style={styles.providerAvatar}>
                  <Text style={styles.providerInitial}>
                    {targetProvider.businessName.charAt(0).toLocaleUpperCase(formatLocale())}
                  </Text>
                </View>
                <View style={styles.providerCopy}>
                  <Text style={styles.cardTitle}>{targetProvider.businessName}</Text>
                  {targetProvider.verificationStatus === 'verified' ? (
                    <View style={styles.verifiedRow}>
                      <MaterialIcons color={colors.primary} name="verified" size={16} />
                      <Text style={styles.verifiedText}>{t('requests.detail.verifiedProvider')}</Text>
                    </View>
                  ) : null}
                </View>
              </View><Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/messages', params: { providerId: targetProvider.id, serviceRequestId: request.id } })} style={styles.viewProviderButton}><Text style={styles.viewProviderButtonText}>{t('requests.detail.messageProvider')}</Text></Pressable></>
            ) : (
              <Text style={styles.emptyText}>{t('requests.detail.providerNotAssigned')}</Text>
            )}
          </View>
        </View>

        <View style={styles.section}>
          <View style={styles.sectionHeadingRow}>
            <View>
              <Text style={styles.sectionTitle}>{t('requests.customerDetail.receivedQuotes')}</Text>
              <Text style={styles.sectionHint}>{t('requests.detail.compareHint')}</Text>
            </View>
            <Text style={styles.quoteCount}>{quoteTotal}</Text>
          </View>

          {quotes.length === 0 ? (
            <View style={styles.emptyCard}>
              <MaterialIcons color={colors.primary} name="request-quote" size={30} />
              <Text style={styles.emptyTitle}>{t('requests.detail.noQuotesTitle')}</Text>
              <Text style={styles.emptyText}>{t('requests.detail.noQuotesBody')}</Text>
            </View>
          ) : (
            <View style={styles.quoteList}>
              {quotes.map((quote) => {
                const provider = providers.get(quote.providerId);
                const expired = Boolean(
                  quote.expiresAt && new Date(quote.expiresAt).getTime() <= Date.now(),
                );
                const accepted = quote.status === 'accepted';
                const canDecide =
                  quote.status === 'pending' &&
                  !expired &&
                  !acceptedQuoteExists &&
                  requestAllowsQuoteDecision;
                const actionBusy = quoteAction?.quoteId === quote.id;
                const canCreateBooking =
                  accepted &&
                  request.customerId === user?.id &&
                  !['closed', 'cancelled'].includes(request.status);

                return (
                  <View
                    key={quote.id}
                    style={[styles.quoteCard, accepted && styles.acceptedQuote]}>
                    <View style={styles.quoteHeader}>
                      <View style={styles.quoteProviderCopy}>
                        <Text style={styles.cardTitle}>
                          {provider?.businessName ?? t('requests.detail.provider')}
                        </Text>
                        {accepted ? (
                          <Text style={styles.acceptedLabel}>
                            {t('requests.detail.acceptedQuote').toLocaleUpperCase(formatLocale())}
                          </Text>
                        ) : null}
                      </View>
                      <View
                        style={[
                          styles.quoteStatus,
                          accepted && styles.quoteStatusAccepted,
                        ]}>
                        <Text
                          style={[
                            styles.quoteStatusText,
                            accepted && styles.quoteStatusTextAccepted,
                            requestLabelStyles.asWritten,
                          ]}>
                          {quoteStatusLabel(quote.status)}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.quotePrice}>
                      {formatMoney(quote.amountMinor, quote.currency)}
                    </Text>
                    <Text style={styles.quoteMessage}>
                      {quote.message || t('requests.shared.noDescription')}
                    </Text>
                    <View style={styles.divider} />
                    <RequestInfoRow
                      icon="schedule"
                      label={t('requests.detail.proposedTime', { timeZone: DEVICE_TIMEZONE })}
                      value={formatSchedule(quote.proposedStartAt, quote.proposedEndAt)}
                    />
                    <RequestInfoRow
                      icon="hourglass-bottom"
                      label={t('requests.detail.validUntil', { timeZone: DEVICE_TIMEZONE })}
                      value={
                        expired && quote.status === 'pending'
                          ? `${formatDateTime(quote.expiresAt)} · ${t('requests.customerDetail.pastExpiry')}`
                          : formatDateTime(quote.expiresAt)
                      }
                    />
                    {accepted ? (
                      <View style={styles.bookingPanel}>
                        {existingBooking ? (
                          <View style={styles.bookingResultRow}>
                            <MaterialIcons
                              color={colors.primary}
                              name="check-circle"
                              size={20}
                            />
                            <View style={styles.bookingResultCopy}>
                              <Text style={styles.bookingResultTitle}>{t('requests.detail.bookingCreatedTitle')}</Text>
                              <Text style={styles.bookingResultText}>
                                {t('requests.detail.bookingReference', {
                                  reference: existingBooking.id.slice(0, 8).toUpperCase(),
                                })}
                              </Text>
                            </View>
                          </View>
                        ) : bookingCheckStatus === 'checking' ? (
                          <View style={styles.bookingResultRow}>
                            <ActivityIndicator color={colors.primary} size="small" />
                            <Text style={styles.bookingResultText}>
                              {t('requests.detail.checkingBooking')}
                            </Text>
                          </View>
                        ) : (
                          <View style={styles.bookingResultCopy}>
                            <Text style={styles.bookingResultTitle}>{t('requests.detail.readyToBook')}</Text>
                            <Text style={styles.bookingResultText}>
                              {t('requests.detail.readyToBookBody')}
                            </Text>
                          </View>
                        )}
                        {bookingErrorMessage ? (
                          <Text style={styles.bookingErrorText}>{userMessageText(bookingErrorMessage)}</Text>
                        ) : null}
                        {!existingBooking &&
                        bookingCheckStatus === 'ready' &&
                        !canCreateBooking ? (
                          <Text style={styles.bookingErrorText}>
                            {t('requests.detail.notEligible')}
                          </Text>
                        ) : null}
                      </View>
                    ) : null}
                    <View style={styles.quoteActions}>
                      <Pressable
                        accessibilityLabel={
                          provider?.businessName
                            ? t('requests.detail.viewProviderLabel', { name: provider.businessName })
                            : t('requests.customerDetail.viewProvider')
                        }
                        accessibilityRole="button"
                        onPress={() =>
                          router.push({
                            pathname: '/provider-service',
                            params: {
                              providerId: quote.providerId,
                              ...(quote.serviceId ? { serviceId: quote.serviceId } : {}),
                            },
                          })
                        }
                        style={({ pressed }) => [
                          styles.viewProviderButton,
                          pressed && styles.buttonPressed,
                        ]}>
                        <Text style={styles.viewProviderButtonText}>{t('requests.customerDetail.viewProvider')}</Text>
                      </Pressable>
                      {canDecide ? (
                        <>
                          <Pressable
                            accessibilityRole="button"
                            disabled={Boolean(quoteAction)}
                            onPress={() => confirmQuoteDecision(quote, 'rejected')}
                            style={({ pressed }) => [
                              styles.rejectQuoteButton,
                              (pressed || quoteAction) && styles.buttonPressed,
                            ]}>
                            {actionBusy && quoteAction.status === 'rejected' ? (
                              <ActivityIndicator color={colors.error} size="small" />
                            ) : (
                              <Text style={styles.rejectQuoteButtonText}>{t('requests.decision.rejectQuote')}</Text>
                            )}
                          </Pressable>
                          <Pressable
                            accessibilityRole="button"
                            disabled={Boolean(quoteAction)}
                            onPress={() => confirmQuoteDecision(quote, 'accepted')}
                            style={({ pressed }) => [
                              styles.acceptQuoteButton,
                              (pressed || quoteAction) && styles.buttonPressed,
                            ]}>
                            {actionBusy && quoteAction.status === 'accepted' ? (
                              <ActivityIndicator color={colors.white} size="small" />
                            ) : (
                              <Text style={styles.acceptQuoteButtonText}>{t('requests.decision.acceptQuote')}</Text>
                            )}
                          </Pressable>
                        </>
                      ) : null}
                      {canOfferPricingHandoff(canDecide, pricingCapability.status) ? (
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => router.push(pricingHandoffRoute(quote.id, request.categoryId, request.locationId))}
                          style={({ pressed }) => [styles.viewProviderButton, pressed && styles.buttonPressed]}>
                          <Text style={styles.viewProviderButtonText}>{t('requests.customerDetail.comparePricing')}</Text>
                        </Pressable>
                      ) : null}
                      {accepted &&
                      !existingBooking &&
                      canCreateBooking &&
                      ['ready', 'error'].includes(bookingCheckStatus) ? (
                        <Pressable
                          accessibilityRole="button"
                          disabled={Boolean(bookingBusy)}
                          onPress={() =>
                            unresolvedBookingAttempt || bookingCheckStatus === 'error'
                              ? void reconcileBooking()
                              : confirmBooking(quote)
                          }
                          style={({ pressed }) => [
                            styles.createBookingButton,
                            (pressed || bookingBusy) && styles.buttonPressed,
                          ]}>
                          {bookingBusy ? (
                            <ActivityIndicator color={colors.white} size="small" />
                          ) : (
                            <Text style={styles.createBookingButtonText}>
                              {unresolvedBookingAttempt
                                ? t('requests.detail.checkBookingStatus')
                                : bookingCheckStatus === 'error'
                                  ? t('requests.detail.retryBookingCheck')
                                  : t('requests.detail.continueToBooking')}
                            </Text>
                          )}
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </View>

        {canRequestReference ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{t('requests.customerDetail.referenceKicker')}</Text>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>{t('requests.customerDetail.referenceTitle')}</Text>
              <Text style={styles.cardCopy}>
                {t('requests.customerDetail.referenceBody')}
              </Text>
              <TextInput
                maxLength={2000}
                multiline
                onChangeText={setReferenceMessage}
                accessibilityLabel={t('requests.customerDetail.referenceQuestion')}
                placeholder={t('requests.customerDetail.referencePlaceholder')}
                placeholderTextColor={colors.muted}
                style={supportStyles.responseInput}
                value={referenceMessage}
              />
              {referenceError ? (
                <Text style={styles.bookingErrorText}>{userMessageText(referenceError)}</Text>
              ) : null}
              <Pressable
                accessibilityRole="button"
                disabled={referenceBusy}
                onPress={() => void requestReference()}
                style={styles.createBookingButton}>
                <Text style={styles.createBookingButtonText}>
                  {referenceBusy
                    ? t('requests.customerDetail.requesting')
                    : t('requests.customerDetail.requestReference')}
                </Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {canClose ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{t('requests.detail.availableActions')}</Text>
            <Pressable
              accessibilityRole="button"
              disabled={closing}
              onPress={confirmClose}
              style={({ pressed }) => [
                styles.closeButton,
                (pressed || closing) && styles.buttonPressed,
              ]}>
              {closing ? <ActivityIndicator color={colors.error} /> : null}
              <Text style={styles.closeButtonText}>
                {closing
                  ? t('requests.customerDetail.closing')
                  : t('requests.customerDetail.closeRequest')}
              </Text>
            </Pressable>
          </View>
        ) : null}

      </ScrollView>
    </SafeAreaView>
  );
}
