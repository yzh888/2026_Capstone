import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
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
import { ProviderExistingQuoteCard } from '@/src/components/provider/ProviderExistingQuoteCard';
import { ProviderQuoteForm } from '@/src/components/provider/ProviderQuoteForm';
import {
  RequestOverviewSection,
  RequestScheduleLocationSection,
  RequestSummaryCard,
} from '@/src/components/requests/RequestDetailsSections';
import { customerRequestDetailStyles as styles } from '@/src/styles';
import { colors, spacing } from '@/src/theme';
import type { Category } from '@/src/types/search';
import type { Location, Quote, ServiceRequest } from '@/src/types/serviceRequests';

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function goBackToRequests() {
  router.replace({
    pathname: '/(provider)/jobs',
    params: { tab: 'requests' },
  });
}

export default function ProviderRequestDetailScreen() {
  const tabBarHeight = useBottomTabBarHeight();
  const params = useLocalSearchParams<{ requestId?: string | string[] }>();
  const requestId = firstValue(params.requestId);
  const [request, setRequest] = useState<ServiceRequest | null>(null);
  const [category, setCategory] = useState<Category | null>(null);
  const [location, setLocation] = useState<Location | null>(null);
  const [screenStatus, setScreenStatus] =
    useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [quote, setQuote] = useState<Quote | null>(null);
  const [refreshing, setRefreshing] = useState(false);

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
            serviceRequestsApi.listQuotes(requestId, { page: 1, limit: 1, signal }),
          ]);
        const nextRequest = requestResponse.serviceRequest;

        setRequest(nextRequest);
        setCategory(
          categoryResponse.categories.find((item) => item.id === nextRequest.categoryId) ?? null,
        );
        setLocation(
          locationResponse.locations.find((item) => item.id === nextRequest.locationId) ?? null,
        );
        setQuote(quoteResponse.quotes[0] ?? null);
        setScreenStatus('ready');
        return true;
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return false;
        setErrorMessage(
          error instanceof ApiError
            ? error.message
            : 'Unable to load this assigned request.',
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

  const quoteSubmitted = useCallback(async () => {
    const refreshed = await load(undefined, false);
    if (refreshed) setSuccessMessage('Quote submitted successfully.');
  }, [load]);

  const quoteWithdrawn = useCallback(
    async (withdrawnQuote: Quote) => {
      setQuote(withdrawnQuote);
      const refreshed = await load(undefined, false);
      if (refreshed) setSuccessMessage('Quote withdrawn successfully.');
    },
    [load],
  );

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
            accessibilityLabel="Back to provider requests"
            accessibilityRole="button"
            hitSlop={12}
            onPress={goBackToRequests}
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
          accessibilityLabel="Back to provider requests"
          accessibilityRole="button"
          hitSlop={12}
          onPress={goBackToRequests}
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
        <RequestSummaryCard categoryName={category?.name} request={request} />
        <RequestOverviewSection categoryName={category?.name} request={request} />
        <RequestScheduleLocationSection location={location} request={request} />

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Conversation</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/(provider)/messages', params: { providerId: request.providerId ?? '', serviceRequestId: request.id } })}
            style={styles.viewProviderButton}>
            <Text style={styles.viewProviderButtonText}>Open linked conversation</Text>
          </Pressable>
        </View>

        {quote ? (
          <ProviderExistingQuoteCard onWithdrawn={quoteWithdrawn} quote={quote} />
        ) : ['open', 'matched', 'quoted'].includes(request.status) ? (
          <ProviderQuoteForm onSubmitted={quoteSubmitted} request={request} />
        ) : (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Quote</Text>
            <View style={styles.emptyCard}>
              <MaterialIcons color={colors.muted} name="block" size={31} />
              <Text style={styles.emptyTitle}>Quotes are closed</Text>
              <Text style={styles.emptyText}>
                This request is no longer accepting quotes.
              </Text>
            </View>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
