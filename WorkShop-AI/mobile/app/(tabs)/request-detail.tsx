import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  RequestOverviewSection,
  RequestScheduleLocationSection,
  RequestSummaryCard,
} from '@/src/components/requests/RequestDetailsSections';
import { useAuth } from '@/src/context/AuthContext';
import { useSupport } from '@/src/context/SupportContext';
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
import { deviceTimezone } from '@/src/utils/timezone';

const DEVICE_TIMEZONE = deviceTimezone();

type CustomerQuoteAction = 'accepted' | 'rejected';

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function bookingTimes(quote: Quote, request: ServiceRequest) {
  const useProposedTime = Boolean(quote.proposedStartAt && quote.proposedEndAt);
  const startValue = useProposedTime
    ? quote.proposedStartAt
    : request.preferredStartAt;
  const endValue = useProposedTime ? quote.proposedEndAt : request.preferredEndAt;

  if (!startValue || !endValue) {
    throw new Error(
      'A complete start and end time is required before this quote can be booked.',
    );
  }

  const startsAt = new Date(startValue);
  const endsAt = new Date(endValue);
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
    throw new Error('The booking schedule is invalid.');
  }
  if (startsAt.getTime() <= Date.now()) {
    throw new Error('The booking start time must be in the future.');
  }
  if (endsAt <= startsAt) {
    throw new Error('The booking end time must be later than the start time.');
  }

  return { startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() };
}

function bookingError(error: unknown) {
  if (error instanceof ApiError) {
    const messages: Record<string, string> = {
      QUOTE_NOT_ACCEPTED: 'This quote is no longer accepted.',
      BOOKING_EXISTS: 'A booking already exists for this request or quote.',
      PROVIDER_UNAVAILABLE: 'The provider is unavailable at this time.',
      BOOKING_CONFLICT: 'This time is no longer available.',
      INVALID_LOCATION: 'The service location is no longer valid.',
      FORBIDDEN: 'You do not have permission to create this booking.',
    };
    return messages[error.code] ?? error.message;
  }
  return error instanceof Error
    ? error.message
    : 'Unable to create the booking. Check your connection and try again.';
}

function isUncertainBookingResult(error: unknown) {
  return !(error instanceof ApiError) || error.status === null || error.status >= 500;
}

export default function RequestDetailRoute() {
  const tabBarHeight = useBottomTabBarHeight();
  const { user } = useAuth();
  const { conversations } = useSupport();
  const params = useLocalSearchParams<{
    created?: string | string[];
    requestId?: string | string[];
  }>();
  const requestId = firstValue(params.requestId);
  const created = firstValue(params.created) === '1';

  const [request, setRequest] = useState<ServiceRequest | null>(null);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [quoteTotal, setQuoteTotal] = useState(0);
  const [category, setCategory] = useState<Category | null>(null);
  const [location, setLocation] = useState<Location | null>(null);
  const [providers, setProviders] = useState(new Map<string, ProviderProfile>());
  const [service, setService] = useState<Service | null>(null);
  const [screenStatus, setScreenStatus] =
    useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState(
    created ? 'Your request was submitted successfully.' : '',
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
  const [bookingErrorMessage, setBookingErrorMessage] = useState('');
  const [unresolvedBookingAttempt, setUnresolvedBookingAttempt] = useState(false);
  const bookingActionLock = useRef(false);
  const [referenceMessage, setReferenceMessage] = useState('');
  const [referenceBusy, setReferenceBusy] = useState(false);
  const [referenceError, setReferenceError] = useState('');
  const [informationReplyBusy, setInformationReplyBusy] = useState(false);
  const [informationReplyError, setInformationReplyError] = useState('');

  const load = useCallback(
    async (signal?: AbortSignal, showLoading = true) => {
      if (!requestId) {
        setErrorMessage('The request ID is missing.');
        setScreenStatus('error');
        return false;
      }

      if (showLoading) setScreenStatus('loading');
      setErrorMessage('');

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
        setErrorMessage(
          error instanceof ApiError
            ? error.message
            : 'Unable to load this service request.',
        );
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
    setReferenceError('');
    try {
      await serviceRequestsApi.createReferenceRequest(
        request.id,
        referenceMessage.trim() || undefined,
      );
      router.push({ pathname: '/activity', params: { tab: 'references', scope: 'sent' } });
    } catch (error) {
      setReferenceError(
        error instanceof ApiError ? error.message : 'Unable to request a reference.',
      );
    } finally {
      setReferenceBusy(false);
    }
  };

  const openInformationConversation = async () => {
    if (!request?.providerId || !user || informationReplyBusy) return;
    setInformationReplyBusy(true);
    setInformationReplyError('');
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
      if (!conversation) throw new Error('The message conversation for this request is not available yet.');
      router.push({ pathname: '/messages', params: { conversationId: conversation.id } });
    } catch (error) {
      setInformationReplyError(error instanceof Error ? error.message : 'Unable to open this conversation.');
    } finally {
      setInformationReplyBusy(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();

    if (!acceptedQuote || !request || !user) {
      setExistingBooking(null);
      setBookingCheckStatus('idle');
      setBookingErrorMessage('');
      setUnresolvedBookingAttempt(false);
      return () => controller.abort();
    }

    setBookingCheckStatus('checking');
    setBookingErrorMessage('');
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
    setBookingErrorMessage('');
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
        setSuccessMessage('Booking created successfully.');
      } else {
        await setPendingBookingAttempt(user.id, acceptedQuote.id, false);
        setUnresolvedBookingAttempt(false);
        setBookingCheckStatus('ready');
        setBookingErrorMessage(
          'No existing booking was found. Review the quote before trying again.',
        );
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
    setBookingErrorMessage('');
    setSuccessMessage('');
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
        setSuccessMessage('A booking already exists for this accepted quote.');
        return;
      }

      if (
        latestQuote.serviceRequestId !== latestRequest.id ||
        latestRequest.customerId !== user.id ||
        latestQuote.status !== 'accepted' ||
        ['closed', 'cancelled'].includes(latestRequest.status)
      ) {
        setBookingErrorMessage('This request is no longer eligible for booking.');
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
      setSuccessMessage('Booking created successfully.');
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
            setSuccessMessage('Booking created successfully.');
          } else {
            setBookingErrorMessage(
              'The submission result is uncertain. Check booking status before trying again.',
            );
          }
        } catch {
          setBookingErrorMessage(
            'The submission result is uncertain. Check booking status before trying again.',
          );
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
        'Create this booking?',
        `${formatMoney(quote.amountMinor, quote.currency)}\n${formatSchedule(times.startsAt, times.endsAt)}\n${formatLocation(location)}`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Create Booking', onPress: () => void createBooking(quote) },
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
      setErrorMessage('');
      setSuccessMessage('');

      try {
        const updated = await serviceRequestsApi.updateQuote(quote.id, status);
        const refreshed = await load(undefined, false);
        if (refreshed) {
          setSuccessMessage(
            status === 'accepted'
              ? 'Quote accepted successfully.'
              : 'Quote rejected successfully.',
          );
          if (status === 'accepted') confirmBooking(updated.quote);
        } else {
          setErrorMessage(
            `The quote was ${status}, but the latest request data could not be loaded. Pull down to refresh.`,
          );
        }
      } catch (error) {
        const actionError =
          error instanceof ApiError
            ? error.message
            : `Unable to ${status === 'accepted' ? 'accept' : 'reject'} this quote.`;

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
    const providerName = providers.get(quote.providerId)?.businessName ?? 'this provider';

    Alert.alert(
      accepting ? 'Accept this quote?' : 'Reject this quote?',
      accepting
        ? `Accept ${providerName}'s quote for ${formatMoney(quote.amountMinor, quote.currency)}? This will match the request with this provider.`
        : `Reject ${providerName}'s quote? This will not close the service request.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: accepting ? 'Accept Quote' : 'Reject Quote',
          style: accepting ? 'default' : 'destructive',
          onPress: () => void decideQuote(quote, status),
        },
      ],
    );
  };

  const closeRequest = useCallback(async () => {
    if (!request || closing) return;
    setClosing(true);
    setErrorMessage('');
    setSuccessMessage('');
    try {
      await serviceRequestsApi.update(request.id, { status: 'closed' });
      const refreshed = await load(undefined, false);
      if (refreshed) setSuccessMessage('Service request closed successfully.');
    } catch (error) {
      setErrorMessage(
        error instanceof ApiError ? error.message : 'Unable to close this request.',
      );
    } finally {
      setClosing(false);
    }
  }, [closing, load, request]);

  const confirmClose = () => {
    Alert.alert(
      'Close this request?',
      'You may no longer receive new quotes for it.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Close Request',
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
          <Text style={styles.stateTitle}>Loading request…</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (screenStatus === 'error' || !request) {
    return (
      <SafeAreaView edges={['top']} style={styles.safe}>
        <View style={styles.errorHeader}>
          <Pressable
            accessibilityLabel="Go back"
            hitSlop={12}
            onPress={() => router.back()}
            style={styles.backButton}>
            <MaterialIcons color={colors.text} name="arrow-back" size={25} />
          </Pressable>
        </View>
        <View style={styles.stateContainer}>
          <MaterialIcons color={colors.error} name="error-outline" size={44} />
          <Text style={styles.stateTitle}>Request unavailable</Text>
          <Text style={styles.stateCopy}>{errorMessage}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => void load()}
            style={styles.retryButton}>
            <Text style={styles.retryButtonText}>Try again</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <View style={styles.header}>
        <Pressable
          accessibilityLabel="Go back"
          hitSlop={12}
          onPress={() => router.back()}
          style={styles.backButton}>
          <MaterialIcons color={colors.text} name="arrow-back" size={25} />
        </Pressable>
        <View style={styles.headerCopy}>
          <Text style={styles.headerTitle}>Request details</Text>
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
          <Text style={styles.successBanner}>{successMessage}</Text>
        ) : null}
        {errorMessage ? <Text style={styles.errorBanner}>{errorMessage}</Text> : null}

        <RequestSummaryCard categoryName={category?.name} request={request} />

        {request.providerResponseStatus === 'declined' ? <View style={styles.section}><Text style={styles.sectionTitle}>Request declined</Text><View style={styles.card}><Text style={styles.cardCopy}>{request.providerResponseNote || 'This provider is unable to take this request at the moment.'}</Text><Text style={styles.sectionHint}>This request and its attachments remain read-only.</Text><Pressable accessibilityRole="button" onPress={() => router.push('/search')} style={styles.retryButton}><Text style={styles.retryButtonText}>Create new request</Text></Pressable></View></View> : null}

        {request.providerResponseStatus === 'needs_information' ? <View style={styles.section}><Text style={styles.sectionTitle}>Additional information requested</Text><View style={styles.card}><Text style={styles.cardCopy}>The provider has sent a question about this request. Reply in the existing conversation.</Text>{informationReplyError ? <Text style={styles.bookingErrorText}>{informationReplyError}</Text> : null}<Pressable accessibilityRole="button" disabled={informationReplyBusy} onPress={() => void openInformationConversation()} style={styles.createBookingButton}>{informationReplyBusy ? <ActivityIndicator color={colors.white} size="small" /> : <Text style={styles.createBookingButtonText}>{informationReplyError ? 'Try again' : 'Reply in messages'}</Text>}</Pressable></View></View> : null}

        <RequestOverviewSection categoryName={category?.name} request={request} />

        {service ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Service</Text>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>{service.title}</Text>
              <Text style={styles.cardCopy}>{service.description}</Text>
              <View style={styles.inlineMeta}>
                <Text style={styles.infoLabel}>Listed price</Text>
                <Text style={styles.price}>
                  {formatMoney(service.priceMinor, service.currency)}
                </Text>
              </View>
            </View>
          </View>
        ) : null}

        <RequestScheduleLocationSection location={location} request={request} />

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Provider</Text>
          <View style={styles.card}>
            {targetProvider ? (
              <><View style={styles.providerRow}>
                <View style={styles.providerAvatar}>
                  <Text style={styles.providerInitial}>
                    {targetProvider.businessName.charAt(0).toUpperCase()}
                  </Text>
                </View>
                <View style={styles.providerCopy}>
                  <Text style={styles.cardTitle}>{targetProvider.businessName}</Text>
                  {targetProvider.verificationStatus === 'verified' ? (
                    <View style={styles.verifiedRow}>
                      <MaterialIcons color={colors.primary} name="verified" size={16} />
                      <Text style={styles.verifiedText}>Verified provider</Text>
                    </View>
                  ) : null}
                </View>
              </View><Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/messages', params: { providerId: targetProvider.id, serviceRequestId: request.id } })} style={styles.viewProviderButton}><Text style={styles.viewProviderButtonText}>Message provider</Text></Pressable></>
            ) : (
              <Text style={styles.emptyText}>Provider not assigned yet.</Text>
            )}
          </View>
        </View>

        <View style={styles.section}>
          <View style={styles.sectionHeadingRow}>
            <View>
              <Text style={styles.sectionTitle}>Received quotes</Text>
              <Text style={styles.sectionHint}>Compare provider responses.</Text>
            </View>
            <Text style={styles.quoteCount}>{quoteTotal}</Text>
          </View>

          {quotes.length === 0 ? (
            <View style={styles.emptyCard}>
              <MaterialIcons color={colors.primary} name="request-quote" size={30} />
              <Text style={styles.emptyTitle}>No quotes received yet</Text>
              <Text style={styles.emptyText}>
                The provider can respond while this request accepts quotes.
              </Text>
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
                          {provider?.businessName ?? 'Provider'}
                        </Text>
                        {accepted ? (
                          <Text style={styles.acceptedLabel}>ACCEPTED QUOTE</Text>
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
                          ]}>
                          {quote.status}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.quotePrice}>
                      {formatMoney(quote.amountMinor, quote.currency)}
                    </Text>
                    <Text style={styles.quoteMessage}>
                      {quote.message || 'No description provided.'}
                    </Text>
                    <View style={styles.divider} />
                    <RequestInfoRow
                      icon="schedule"
                      label={`Proposed time · ${DEVICE_TIMEZONE}`}
                      value={formatSchedule(quote.proposedStartAt, quote.proposedEndAt)}
                    />
                    <RequestInfoRow
                      icon="hourglass-bottom"
                      label={`Valid until · ${DEVICE_TIMEZONE}`}
                      value={
                        expired && quote.status === 'pending'
                          ? `${formatDateTime(quote.expiresAt)} · Past expiry`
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
                              <Text style={styles.bookingResultTitle}>Booking created</Text>
                              <Text style={styles.bookingResultText}>
                                Reference #{existingBooking.id.slice(0, 8).toUpperCase()}
                              </Text>
                            </View>
                          </View>
                        ) : bookingCheckStatus === 'checking' ? (
                          <View style={styles.bookingResultRow}>
                            <ActivityIndicator color={colors.primary} size="small" />
                            <Text style={styles.bookingResultText}>
                              Checking booking status…
                            </Text>
                          </View>
                        ) : (
                          <View style={styles.bookingResultCopy}>
                            <Text style={styles.bookingResultTitle}>Ready to book</Text>
                            <Text style={styles.bookingResultText}>
                              Confirm the accepted schedule and create your booking.
                            </Text>
                          </View>
                        )}
                        {bookingErrorMessage ? (
                          <Text style={styles.bookingErrorText}>{bookingErrorMessage}</Text>
                        ) : null}
                        {!existingBooking &&
                        bookingCheckStatus === 'ready' &&
                        !canCreateBooking ? (
                          <Text style={styles.bookingErrorText}>
                            This request is no longer eligible for booking.
                          </Text>
                        ) : null}
                      </View>
                    ) : null}
                    <View style={styles.quoteActions}>
                      <Pressable
                        accessibilityLabel={`View provider ${provider?.businessName ?? ''}`.trim()}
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
                        <Text style={styles.viewProviderButtonText}>View Provider</Text>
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
                              <Text style={styles.rejectQuoteButtonText}>Reject Quote</Text>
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
                              <Text style={styles.acceptQuoteButtonText}>Accept Quote</Text>
                            )}
                          </Pressable>
                        </>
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
                                ? 'Check Booking Status'
                                : bookingCheckStatus === 'error'
                                  ? 'Retry Booking Check'
                                  : 'Continue to Booking'}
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
            <Text style={styles.sectionTitle}>Customer reference</Text>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Ask a previous customer</Text>
              <Text style={styles.cardCopy}>
                Ask about their experience with this provider before making your decision.
              </Text>
              <TextInput
                maxLength={2000}
                multiline
                onChangeText={setReferenceMessage}
                placeholder="For example: Did the final price match the quote?"
                placeholderTextColor={colors.muted}
                style={supportStyles.responseInput}
                value={referenceMessage}
              />
              {referenceError ? (
                <Text style={styles.bookingErrorText}>{referenceError}</Text>
              ) : null}
              <Pressable
                accessibilityRole="button"
                disabled={referenceBusy}
                onPress={() => void requestReference()}
                style={styles.createBookingButton}>
                <Text style={styles.createBookingButtonText}>
                  {referenceBusy ? 'Requesting…' : 'Request a reference'}
                </Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {canClose ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Available actions</Text>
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
                {closing ? 'Closing…' : 'Close Request'}
              </Text>
            </Pressable>
          </View>
        ) : null}

      </ScrollView>
    </SafeAreaView>
  );
}
