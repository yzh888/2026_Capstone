import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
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

import { ApiError } from '@/src/api/client';
import { marketplaceApi } from '@/src/api/marketplace';
import { serviceRequestsApi } from '@/src/api/serviceRequests';
import {
  customerRequestDetailStyles as styles,
  customerRequestsStyles as requestListStyles,
} from '@/src/styles';
import { colors, spacing } from '@/src/theme';
import type { ProviderProfile, Service } from '@/src/types/marketplace';
import type { Category } from '@/src/types/search';
import type {
  Location,
  Quote,
  ServiceRequest,
  ServiceRequestStatus,
} from '@/src/types/serviceRequests';

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function formatMoney(amountMinor: number, currency: string) {
  try {
    const formatter = new Intl.NumberFormat('en-AU', {
      style: 'currency',
      currency,
    });
    const fractionDigits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
    return formatter.format(amountMinor / 10 ** fractionDigits);
  } catch {
    return `${currency} ${(amountMinor / 100).toFixed(2)}`;
  }
}

function formatBudget(request: ServiceRequest) {
  const minimum = request.budgetMinMinor;
  const maximum = request.budgetMaxMinor;

  if (minimum == null && maximum == null) return 'Not specified';
  if (minimum != null && maximum != null) {
    return `${formatMoney(minimum, request.currency)} – ${formatMoney(maximum, request.currency)}`;
  }
  if (minimum != null) return `From ${formatMoney(minimum, request.currency)}`;
  return `Up to ${formatMoney(maximum!, request.currency)}`;
}

function formatDateTime(value: string | null) {
  if (!value) return 'Not specified';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unavailable';
  return date.toLocaleString('en-AU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatSchedule(startValue: string | null, endValue: string | null) {
  if (!startValue) return 'Flexible';
  const start = new Date(startValue);
  if (Number.isNaN(start.getTime())) return 'Unavailable';

  const date = start.toLocaleDateString('en-AU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const startTime = start.toLocaleTimeString('en-AU', {
    hour: 'numeric',
    minute: '2-digit',
  });
  if (!endValue) return `${date}, ${startTime}`;

  const end = new Date(endValue);
  if (Number.isNaN(end.getTime())) return `${date}, ${startTime}`;
  const endTime = end.toLocaleTimeString('en-AU', {
    hour: 'numeric',
    minute: '2-digit',
  });
  return `${date}, ${startTime}–${endTime}`;
}

function formatLocation(location: Location | null) {
  if (!location) return 'Location unavailable';
  return [location.address, location.district, location.city].filter(Boolean).join(', ');
}

function statusTone(status: ServiceRequestStatus) {
  if (status === 'booked') return requestListStyles.statusBooked;
  if (status === 'cancelled' || status === 'closed') return requestListStyles.statusClosed;
  if (status === 'quoted') return requestListStyles.statusQuoted;
  if (status === 'matched') return requestListStyles.statusMatched;
  if (status === 'draft') return requestListStyles.statusDraft;
  return requestListStyles.statusOpen;
}

function InfoRow({
  icon,
  label,
  value,
}: {
  icon: keyof typeof MaterialIcons.glyphMap;
  label: string;
  value: string;
}) {
  return (
    <View style={styles.infoRow}>
      <View style={styles.infoIcon}>
        <MaterialIcons color={colors.primary} name={icon} size={19} />
      </View>
      <View style={styles.infoCopy}>
        <Text style={styles.infoLabel}>{label}</Text>
        <Text style={styles.infoValue}>{value}</Text>
      </View>
    </View>
  );
}

export default function RequestDetailRoute() {
  const tabBarHeight = useBottomTabBarHeight();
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
  const targetProvider = request?.providerId
    ? providers.get(request.providerId)
    : undefined;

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

        <View style={styles.summaryCard}>
          <View style={styles.summaryTopRow}>
            <Text style={styles.eyebrow}>{category?.name ?? 'SERVICE REQUEST'}</Text>
            <View style={[requestListStyles.statusBadge, statusTone(request.status)]}>
              <Text style={requestListStyles.statusText}>{request.status}</Text>
            </View>
          </View>
          <Text style={styles.requestTitle}>{request.rawQuery}</Text>
          <Text style={styles.submittedAt}>
            Submitted {formatDateTime(request.createdAt)}
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Request overview</Text>
          <View style={styles.card}>
            <Text style={styles.descriptionLabel}>Description</Text>
            <Text style={styles.description}>
              {request.description || 'No additional details were provided.'}
            </Text>
            <View style={styles.divider} />
            <InfoRow
              icon="category"
              label="Category"
              value={category?.name ?? 'Not specified'}
            />
            <InfoRow
              icon="priority-high"
              label="Urgency"
              value={request.urgency.charAt(0).toUpperCase() + request.urgency.slice(1)}
            />
            <InfoRow icon="payments" label="Budget" value={formatBudget(request)} />
          </View>
        </View>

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

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Schedule & location</Text>
          <View style={styles.card}>
            <InfoRow
              icon="event"
              label="Preferred time"
              value={formatSchedule(request.preferredStartAt, request.preferredEndAt)}
            />
            <InfoRow
              icon="location-on"
              label="Service location"
              value={formatLocation(location)}
            />
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Provider</Text>
          <View style={styles.card}>
            {targetProvider ? (
              <View style={styles.providerRow}>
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
              </View>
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
                    <InfoRow
                      icon="schedule"
                      label="Proposed time"
                      value={formatSchedule(quote.proposedStartAt, quote.proposedEndAt)}
                    />
                    <InfoRow
                      icon="hourglass-bottom"
                      label="Valid until"
                      value={
                        expired && quote.status === 'pending'
                          ? `${formatDateTime(quote.expiresAt)} · Past expiry`
                          : formatDateTime(quote.expiresAt)
                      }
                    />
                  </View>
                );
              })}
            </View>
          )}
        </View>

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
